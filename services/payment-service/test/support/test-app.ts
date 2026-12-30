import { randomUUID } from "node:crypto";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, inject } from "vitest";
import { buildApp } from "../../src/app.js";
import { sha256 } from "../../src/common/credentials.js";
import { CardPaymentHandler } from "../../src/payments/methods/card-payment-handler.js";
import { HandlerRegistry, type PaymentMethodHandler } from "../../src/payments/methods/payment-method-handler.js";
import { QrPaymentHandler } from "../../src/payments/methods/qr-payment-handler.js";
import { PaymentService } from "../../src/payments/payment-service.js";

export const TICKET_SECRET = "ticket-service-test-secret";
export const CARD = {
  method: "CARD",
  details: { number: "4242 4242 4242 4242", expiryMonth: 12, expiryYear: new Date().getUTCFullYear() + 2 },
};
export const QR = { method: "QR", details: { scheme: "UPI" } };

export interface PaymentBody {
  readonly paymentId: string;
  readonly status: string;
  readonly method: string | null;
  readonly amountMinor: number;
  readonly display: Record<string, string> | null;
  readonly nextAction: { type: string; payload: string; completesAt: string } | null;
  readonly transaction: { transactionId: string; paymentReference: string; completedAt: string } | null;
}

export interface RegisteredOrder {
  readonly orderId: string;
  readonly paymentId: string;
  readonly token: string;
  readonly registration: Record<string, unknown>;
}

/** The next whole second at least this far away. Registration accepts whole seconds only. */
export const secondsFromNow = (seconds: number) =>
  new Date(Math.ceil(Date.now() / 1000 + seconds) * 1000).toISOString();

export class TestApp {
  readonly logs: string[] = [];

  private constructor(
    readonly pool: pg.Pool,
    readonly payments: PaymentService,
    private readonly create: (logs: string[]) => Promise<FastifyInstance>,
  ) {}

  fastify!: FastifyInstance;

  static async start(extraHandlers: readonly PaymentMethodHandler[] = [], url = inject("appUrl"), confirmsPerMinute = 10_000): Promise<TestApp> {
    const pool = new pg.Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 3000 });
    pool.on("error", () => undefined);
    const handlers = new HandlerRegistry([new CardPaymentHandler(), new QrPaymentHandler(), ...extraHandlers]);
    const payments = new PaymentService(pool, handlers);
    const app = new TestApp(pool, payments, (logs) => buildApp({
      pool, payments, handlers, ticketSecretHash: sha256(TICKET_SECRET), confirmsPerMinute,
      logger: { level: "trace", stream: { write: (line: string) => void logs.push(line) } },
    }));
    app.fastify = await app.create(app.logs);
    return app;
  }

  async stop(): Promise<void> {
    await this.fastify.close();
    await this.pool.end();
  }

  internal(method: "GET" | "PUT" | "POST", url: string, body?: object, headers: Record<string, string> = {}) {
    return this.fastify.inject({
      method,
      url: `/internal${url}`,
      headers: { "x-client-id": "ticket-service", "x-client-secret": TICKET_SECRET, ...headers },
      ...(body ? { payload: body } : {}),
    });
  }

  async register(changes: Record<string, unknown> = {}): Promise<RegisteredOrder> {
    const orderId = randomUUID();
    const token = `token-${orderId}`;
    const registration = {
      amountMinor: 70000, currency: "AED", expiresAt: secondsFromNow(600),
      checkoutTokenHash: sha256(token).toString("hex"), ...changes,
    };
    const response = await this.internal("PUT", `/payments/by-order/${orderId}`, registration);
    if (response.statusCode !== 201) {
      throw new Error(`Registration failed: ${response.body}`);
    }
    return { orderId, token, registration, paymentId: dataOf<{ paymentId: string }>(response).paymentId };
  }

  confirm(order: RegisteredOrder, body: object, key: string = randomUUID(), token = order.token) {
    return this.fastify.inject({
      method: "POST",
      url: `/api/payments/${order.paymentId}/confirm`,
      headers: { authorization: `Bearer ${token}`, "idempotency-key": key },
      payload: body,
    });
  }

  cancel(order: RegisteredOrder) {
    return this.internal("POST", `/payments/${order.paymentId}/cancel`);
  }

  view(order: RegisteredOrder, token = order.token) {
    return this.fastify.inject({
      url: `/api/payments/${order.paymentId}`,
      headers: { authorization: `Bearer ${token}` },
    });
  }
}

// The caller states the expected type, as with response.json<T>().
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
export const dataOf = <T = PaymentBody>(response: LightMyRequestResponse) => response.json<{ data: T }>().data;
export const errorOf = (response: LightMyRequestResponse) =>
  response.json<{ error: { code: string; message: string; details: string[] } }>().error;

/** Transactions cannot be changed, not even by the owner. Tests switch that protection off for one statement. */
export async function changeHistory(owner: pg.Pool, sql: string): Promise<void> {
  await owner.query(
    `BEGIN; ALTER TABLE transactions DISABLE TRIGGER USER; ${sql};
     ALTER TABLE transactions ENABLE TRIGGER USER; COMMIT`);
}

/** An empty database for every test. The owner login may do what the service must not. */
export function useDatabase() {
  const owner = new pg.Pool({ connectionString: inject("ownerUrl"), max: 3 });
  beforeEach(() => changeHistory(owner, "TRUNCATE outbox_events, transactions, payments"));
  afterAll(() => owner.end());
  return owner;
}

export function useTestApp(extraHandlers: readonly PaymentMethodHandler[] = []) {
  const owner = useDatabase();
  const context = {} as { app: TestApp };
  beforeEach(async () => {
    context.app = await TestApp.start(extraHandlers);
  });
  afterEach(() => context.app.stop());

  const count = async (table: "transactions" | "outbox_events" | "payments") => {
    const { rows } = await owner.query<{ count: number }>(`SELECT count(*)::int AS count FROM ${table}`);
    return rows[0]?.count;
  };
  /** Moves the end of a QR wait into the past, so tests do not have to wait 8 seconds. */
  const endWaiting = (order: RegisteredOrder) =>
    owner.query("UPDATE payments SET process_after = now() - interval '1 second' WHERE id = $1", [order.paymentId]);
  const passDeadline = (order: RegisteredOrder) =>
    owner.query("UPDATE payments SET expires_at = now() - interval '1 minute' WHERE id = $1", [order.paymentId]);
  return { context, owner, count, endWaiting, passDeadline };
}

import { vi } from "vitest";
import type { Payment } from "../../src/api/payments";
import type { Order, TicketType } from "../../src/api/tickets";

export interface Call {
  readonly route: string;
  readonly headers: Headers;
  readonly body: unknown;
}

type Answer = Response | Error;
type Handler = (call: Call) => Answer | Promise<Answer>;

/** Stands in for the network only. Everything above it, including the API client, is the real code. */
export function fakeApi(handlers: Readonly<Record<string, Handler>>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    const body: unknown = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    const call = { route: `${init.method ?? "GET"} ${path}`, headers: new Headers(init.headers), body };
    calls.push(call);
    const handler = handlers[call.route];
    if (!handler) {
      throw new Error(`Unexpected request: ${call.route}`);
    }
    const answer = await handler(call);
    if (answer instanceof Error) {
      throw answer;
    }
    return answer;
  });
  return calls;
}

export const ok = (data: unknown, status = 200): Response =>
  Response.json({ success: true, data, error: null, meta: null }, { status });

export const page = (data: readonly unknown[], meta: { total: number; page: number; limit: number }): Response =>
  Response.json({ success: true, data, error: null, meta });

export const refused = (status: number, code: string, message = code, details: string[] = []): Response =>
  Response.json({ success: false, data: null, error: { code, message, details }, meta: null }, { status });

export const noAnswer = (): Error => new TypeError("Failed to fetch");

/** Answers in turn, then keeps repeating the last one. */
export function inTurn(...answers: readonly (() => Answer | Promise<Answer>)[]): Handler {
  let index = 0;
  return () => {
    const answer = answers[Math.min(index, answers.length - 1)];
    index += 1;
    return answer?.() ?? new Error("No answer was prepared.");
  };
}

export const TICKETS: TicketType[] = [
  { code: "GOLD", name: "Gold", priceMinor: 10000, currency: "AED", quota: 100, available: 100 },
  { code: "PREMIUM", name: "Premium", priceMinor: 20000, currency: "AED", quota: 100, available: 3 },
  { code: "VIP", name: "VIP", priceMinor: 50000, currency: "AED", quota: 100, available: 0 },
];

export const ORDER_ID = "0b0e7c4e-0000-4000-8000-000000000001";
export const PAYMENT_ID = "0b0e7c4e-0000-4000-8000-000000000002";
export const TOKEN = "checkout-token";

export function order(changes: Partial<Order> = {}): Omit<Order, "clockOffsetMs"> {
  const now = Date.now();
  return {
    orderId: ORDER_ID,
    status: "PENDING_PAYMENT",
    canPay: true,
    items: [{ code: "GOLD", name: "Gold", quantity: 2, unitPriceMinor: 10000 }],
    totalMinor: 20000,
    currency: "AED",
    expiresAt: new Date(now + 600_000).toISOString(),
    serverTime: new Date(now).toISOString(),
    paymentId: PAYMENT_ID,
    checkoutToken: null,
    ...changes,
  };
}

export function payment(changes: Partial<Payment> = {}): Payment {
  return {
    paymentId: PAYMENT_ID,
    status: "CREATED",
    method: null,
    amountMinor: 20000,
    currency: "AED",
    display: null,
    nextAction: null,
    transaction: null,
    ...changes,
  };
}

export const paidByCard = (): Payment =>
  payment({
    status: "SUCCEEDED",
    method: "CARD",
    display: { brand: "VISA", last4: "4242" },
    transaction: {
      transactionId: "TXN-TEST1",
      paymentReference: "CARD-TEST1",
      completedAt: "2026-12-30T12:00:00.000Z",
    },
  });

export const waitingForQr = (): Payment =>
  payment({
    status: "PROCESSING",
    method: "QR",
    display: { scheme: "UPI" },
    nextAction: {
      type: "SHOW_QR",
      payload: "SIMULATION:UPI",
      completesAt: new Date(Date.now() + 8000).toISOString(),
    },
  });

export const ROUTES = {
  tickets: "GET /api/ticket-types",
  createOrder: "POST /api/orders",
  order: `GET /api/orders/${ORDER_ID}`,
  register: `POST /api/orders/${ORDER_ID}/payment`,
  payment: `GET /api/payments/${PAYMENT_ID}`,
  confirm: `POST /api/payments/${PAYMENT_ID}/confirm`,
} as const;

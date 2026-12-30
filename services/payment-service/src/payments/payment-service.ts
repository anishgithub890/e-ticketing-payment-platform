import { createHash, randomUUID } from "node:crypto";
import type pg from "pg";
import { ApiError } from "../common/api-error.js";
import { matchesHash } from "../common/credentials.js";
import { inTransaction } from "../common/database.js";
import { addPaymentSucceeded } from "../outbox/outbox-events.js";
import { createReference, type HandlerRegistry, type StartResult } from "./methods/payment-method-handler.js";
import type { Payment, Registration, SafeDetails } from "./payment.js";
import * as repository from "./payment-repository.js";

const VIEWING_TIME_MS = 24 * 60 * 60 * 1000;

export interface ConfirmRequest {
  readonly paymentId: string;
  readonly token: string;
  readonly confirmKey: string;
  readonly method: string;
  readonly details: Readonly<Record<string, unknown>>;
  readonly correlationId: string;
}

/** The lifecycle of a payment. Every status change happens here, behind a lock on the payment's row. */
export class PaymentService {
  constructor(
    private readonly pool: pg.Pool,
    private readonly handlers: HandlerRegistry,
  ) {}

  /**
   * Creates the payment for an order, or returns the existing one if every field matches.
   * A deadline in the past is accepted on purpose: the Ticket Service registers an expired order
   * before cancelling it, so that no payable payment can appear later.
   */
  async register(registration: Registration): Promise<{ payment: Payment; isNew: boolean }> {
    const created = await repository.insertPayment(this.pool, randomUUID(), registration);
    if (created) {
      return { payment: created, isNew: true };
    }
    const existing = await repository.findPaymentByOrder(this.pool, registration.orderId);
    if (!existing || !isSameRegistration(existing, registration)) {
      throw new ApiError(409, "REGISTRATION_CONFLICT", "This order already has a payment with different values.");
    }
    return { payment: existing, isNew: false };
  }

  cancel(paymentId: string): Promise<Payment> {
    return inTransaction(this.pool, async (client) => {
      const payment = await repository.lockPayment(client, paymentId);
      if (!payment) {
        throw notFound();
      }
      if (payment.status === "CREATED") {
        await repository.markCancelled(client, paymentId);
      } else if (payment.status !== "CANCELLED") {
        throw new ApiError(409, "PAYMENT_NOT_CANCELLABLE", `The payment is ${payment.status}.`);
      }
      return { ...payment, status: "CANCELLED" };
    });
  }

  async view(paymentId: string, token: string): Promise<Payment> {
    const payment = await repository.findPayment(this.pool, paymentId);
    // A wrong token gets the same answer as an unknown payment, so IDs cannot be probed.
    if (!payment || !matchesHash(token, payment.checkoutTokenHash)) {
      throw notFound();
    }
    if (Date.now() >= payment.createdAt.getTime() + VIEWING_TIME_MS) {
      throw new ApiError(401, "CHECKOUT_SESSION_ENDED", "This checkout session has ended.");
    }
    return payment;
  }

  async confirm(request: ConfirmRequest): Promise<Payment> {
    const current = await this.view(request.paymentId, request.token);
    const handler = this.handlers.get(request.method);
    // From here on only the safe details exist. The raw input, with any card number, is not used again.
    const display = handler.validate(request.details, current.transaction?.completedAt ?? new Date());
    const confirmation: repository.Confirmation = {
      method: handler.method,
      display,
      confirmKey: request.confirmKey.toLowerCase(),
      fingerprint: fingerprintOf(handler.method, display),
      correlationId: request.correlationId,
    };

    return inTransaction(this.pool, async (client) => {
      const payment = await repository.lockPayment(client, request.paymentId);
      if (!payment) {
        throw notFound();
      }
      // Status before deadline: a retry of a successful payment gets its result, never "expired".
      if (payment.status !== "CREATED") {
        return replay(payment, confirmation);
      }
      const now = await repository.readClock(client);
      if (now >= payment.expiresAt) {
        throw expired();
      }
      const result = handler.start(payment, display);
      if (result.outcome === "pending" && !handler.complete) {
        throw new Error(`The ${handler.method} handler starts pending payments but cannot complete them`);
      }
      await this.applyStart(client, payment, confirmation, result, now);
      return requirePayment(await repository.findPayment(client, payment.id));
    });
  }

  /** Finishes one pending payment. Returns null if there is nothing to do, for example because another worker did it. */
  completePending(paymentId: string): Promise<Payment | null> {
    return inTransaction(this.pool, async (client) => {
      const payment = requirePayment(await repository.lockPayment(client, paymentId));
      const now = await repository.readClock(client);
      if (payment.status !== "PROCESSING" || !payment.method || !payment.processAfter || now < payment.processAfter) {
        return null;
      }
      const completion = this.handlers.get(payment.method).complete?.(payment, payment.display ?? {});
      if (!completion) {
        throw new Error(`The ${payment.method} handler cannot complete a pending payment`);
      }
      await repository.markPendingSucceeded(client, payment.id);
      await recordSuccess(client, payment, payment.method, completion.paymentReference, now, payment.correlationId ?? randomUUID());
      return { ...payment, status: "SUCCEEDED" };
    });
  }

  findDuePaymentIds(): Promise<string[]> {
    return repository.findDuePaymentIds(this.pool);
  }

  private async applyStart(
    client: pg.PoolClient, payment: Payment, confirmation: repository.Confirmation,
    result: StartResult, now: Date,
  ): Promise<void> {
    if (result.outcome === "pending") {
      const processAfter = new Date(now.getTime() + result.delayMs);
      await repository.markProcessing(client, payment.id, confirmation, result.nextAction, processAfter);
      return;
    }
    await repository.markSucceededNow(client, payment.id, confirmation);
    await recordSuccess(client, payment, confirmation.method, result.paymentReference, now, confirmation.correlationId);
  }
}

/** Part of the transaction that marks the payment as successful, so all of it happens or none. */
async function recordSuccess(
  client: pg.PoolClient, payment: Payment, method: string, paymentReference: string,
  completedAt: Date, correlationId: string,
): Promise<void> {
  const transaction = { id: randomUUID(), transactionNo: createReference("TXN"), paymentReference, method, completedAt };
  await repository.insertTransaction(client, payment, transaction);
  await addPaymentSucceeded(client, payment, transaction, correlationId);
}

function replay(payment: Payment, confirmation: repository.Confirmation): Payment {
  if (payment.status === "CANCELLED") {
    throw expired();
  }
  if (payment.confirmKey !== confirmation.confirmKey) {
    throw new ApiError(409, "PAYMENT_ALREADY_CONFIRMED", "This payment was already confirmed.");
  }
  if (!payment.confirmFingerprint?.equals(confirmation.fingerprint)) {
    throw new ApiError(422, "IDEMPOTENCY_KEY_REUSED", "This request key was already used with other payment details.");
  }
  return payment;
}

/** Built from safe details only. A stored hash of a card number could be reversed by trying them all. */
function fingerprintOf(method: string, display: SafeDetails): Buffer {
  const fields = Object.entries(display).sort(([a], [b]) => (a < b ? -1 : 1));
  return createHash("sha256").update(JSON.stringify([method, fields])).digest();
}

function isSameRegistration(payment: Payment, registration: Registration): boolean {
  return payment.amountMinor === registration.amountMinor
    && payment.currency === registration.currency
    && payment.expiresAt.getTime() === registration.expiresAt.getTime()
    && payment.checkoutTokenHash.equals(registration.checkoutTokenHash);
}

function requirePayment(payment: Payment | null): Payment {
  if (!payment) {
    throw new Error("The payment disappeared");
  }
  return payment;
}

const notFound = () => new ApiError(404, "PAYMENT_NOT_FOUND", "The payment does not exist.");
const expired = () =>
  new ApiError(409, "PAYMENT_EXPIRED", "The time to pay has ended. You have not been charged.");

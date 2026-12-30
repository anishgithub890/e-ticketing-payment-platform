import { randomUUID } from "node:crypto";
import type { Payment } from "../payments/payment.js";
import type { NewTransaction, Queryable } from "../payments/payment-repository.js";

export const DESTINATIONS = ["ticket", "ledger"] as const;
export type Destination = (typeof DESTINATIONS)[number];

export interface OutboxEvent {
  readonly id: string;
  readonly eventId: string;
  readonly paymentId: string;
  readonly attempts: number;
  readonly payload: { readonly correlationId: string };
}

const CLAIM_SECONDS = 30;
const MAX_CLAIMED = 5;

/** One row for each receiver, so a slow Ledger never delays the order becoming paid. */
export async function addPaymentSucceeded(
  db: Queryable, payment: Payment, transaction: NewTransaction, correlationId: string,
): Promise<void> {
  const eventId = randomUUID();
  const type = "payment.succeeded";
  const payload = {
    eventId,
    type,
    occurredAt: transaction.completedAt.toISOString(),
    correlationId,
    data: {
      paymentId: payment.id,
      orderId: payment.orderId,
      transactionId: transaction.id,
      transactionNo: transaction.transactionNo,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      method: transaction.method,
    },
  };
  await db.query(
    `INSERT INTO outbox_events (event_id, payment_id, event_type, destination, payload)
     SELECT $1, $2, $3, destination, $4 FROM unnest($5::text[]) AS destination`,
    [eventId, payment.id, type, JSON.stringify(payload), DESTINATIONS],
  );
}

/**
 * Takes a few waiting events by moving their next attempt ahead, so no lock is held while sending.
 * If the process stops now, the events become available again after the claim runs out.
 */
export async function claimEvents(db: Queryable, destination: Destination): Promise<OutboxEvent[]> {
  const { rows } = await db.query<OutboxEvent>(
    // MATERIALIZED runs the selection exactly once. A plain subquery could run again and exceed the limit.
    `WITH due AS MATERIALIZED (
       SELECT id FROM outbox_events
       WHERE destination = $1 AND delivered_at IS NULL AND next_attempt_at <= clock_timestamp()
       ORDER BY next_attempt_at LIMIT $3 FOR UPDATE SKIP LOCKED)
     UPDATE outbox_events AS event
     SET attempts = attempts + 1, next_attempt_at = clock_timestamp() + make_interval(secs => $2)
     FROM due WHERE event.id = due.id
     RETURNING event.id, event_id AS "eventId", payment_id AS "paymentId", attempts, payload`,
    [destination, CLAIM_SECONDS, MAX_CLAIMED],
  );
  return rows;
}

export async function markDelivered(db: Queryable, event: OutboxEvent): Promise<void> {
  await db.query(
    `UPDATE outbox_events SET delivered_at = clock_timestamp(), last_error = NULL
     WHERE id = $1 AND delivered_at IS NULL`,
    [event.id],
  );
}

/** Changes nothing if a newer attempt has started, because that attempt decides. */
export async function markFailed(db: Queryable, event: OutboxEvent, reason: string, retryInMs: number): Promise<void> {
  await db.query(
    `UPDATE outbox_events
     SET last_error = $3, next_attempt_at = clock_timestamp() + make_interval(secs => $4)
     WHERE id = $1 AND attempts = $2 AND delivered_at IS NULL`,
    [event.id, event.attempts, reason, retryInMs / 1000],
  );
}

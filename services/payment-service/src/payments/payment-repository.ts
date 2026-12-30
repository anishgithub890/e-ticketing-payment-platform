import type pg from "pg";
import type { NextAction, Payment, PaymentStatus, Registration, SafeDetails } from "./payment.js";

/** A pool, or a connection with an open transaction. */
export type Queryable = Pick<pg.Pool, "query">;

interface PaymentRow {
  id: string;
  order_id: string;
  status: PaymentStatus;
  amount_minor: string;
  currency: string;
  checkout_token_hash: Buffer;
  method: string | null;
  method_details: { display: SafeDetails; nextAction: NextAction | null; correlationId: string } | null;
  confirm_key: string | null;
  confirm_fingerprint: Buffer | null;
  process_after: Date | null;
  expires_at: Date;
  created_at: Date;
  transaction_no: string | null;
  payment_reference: string | null;
  completed_at: Date | null;
}

export interface Confirmation {
  readonly method: string;
  readonly display: SafeDetails;
  readonly confirmKey: string;
  readonly fingerprint: Buffer;
  readonly correlationId: string;
}

export interface NewTransaction {
  readonly id: string;
  readonly transactionNo: string;
  readonly paymentReference: string;
  readonly method: string;
  readonly completedAt: Date;
}

/** Returns null when the order already has a payment. */
export async function insertPayment(db: Queryable, id: string, registration: Registration): Promise<Payment | null> {
  const { rowCount } = await db.query(
    `INSERT INTO payments (id, order_id, status, amount_minor, currency, checkout_token_hash, expires_at)
     VALUES ($1, $2, 'CREATED', $3, $4, $5, $6) ON CONFLICT (order_id) DO NOTHING`,
    [id, registration.orderId, registration.amountMinor, registration.currency,
      registration.checkoutTokenHash, registration.expiresAt],
  );
  return rowCount === 1 ? findPayment(db, id) : null;
}

export function findPayment(db: Queryable, id: string): Promise<Payment | null> {
  return findBy(db, "payments.id", id);
}

export function findPaymentByOrder(db: Queryable, orderId: string): Promise<Payment | null> {
  return findBy(db, "payments.order_id", orderId);
}

async function findBy(db: Queryable, column: "payments.id" | "payments.order_id", value: string) {
  const { rows } = await db.query<PaymentRow>(
    `SELECT payments.*, transaction_no, payment_reference, completed_at
     FROM payments LEFT JOIN transactions ON payment_id = payments.id WHERE ${column} = $1`,
    [value],
  );
  return rows[0] ? toPayment(rows[0]) : null;
}

/** Waits for the row, then reads it again, so the result includes what the previous holder changed. */
export async function lockPayment(client: pg.PoolClient, id: string): Promise<Payment | null> {
  await client.query("SELECT 1 FROM payments WHERE id = $1 FOR UPDATE", [id]);
  return findPayment(client, id);
}

/** The database clock is the only clock used for deadlines. Cut to whole milliseconds. */
export async function readClock(db: Queryable): Promise<Date> {
  const { rows } = await db.query<{ now: Date }>("SELECT date_trunc('milliseconds', clock_timestamp()) AS now");
  const now = rows[0]?.now;
  if (!now) {
    throw new Error("The database returned no time");
  }
  return now;
}

export async function markProcessing(
  db: Queryable, id: string, confirmation: Confirmation, nextAction: NextAction, processAfter: Date,
): Promise<void> {
  await expectOneRow(db.query(
    `UPDATE payments SET status = 'PROCESSING', method = $2, method_details = $3, confirm_key = $4,
       confirm_fingerprint = $5, process_after = $6, updated_at = clock_timestamp()
     WHERE id = $1 AND status = 'CREATED'`,
    [...confirmationValues(id, confirmation, nextAction), processAfter],
  ));
}

export async function markSucceededNow(db: Queryable, id: string, confirmation: Confirmation): Promise<void> {
  await expectOneRow(db.query(
    `UPDATE payments SET status = 'SUCCEEDED', method = $2, method_details = $3, confirm_key = $4,
       confirm_fingerprint = $5, updated_at = clock_timestamp()
     WHERE id = $1 AND status = 'CREATED'`,
    confirmationValues(id, confirmation, null),
  ));
}

export async function markPendingSucceeded(db: Queryable, id: string): Promise<void> {
  await expectOneRow(db.query(
    `UPDATE payments SET status = 'SUCCEEDED', updated_at = clock_timestamp()
     WHERE id = $1 AND status = 'PROCESSING'`, [id],
  ));
}

export async function markCancelled(db: Queryable, id: string): Promise<void> {
  await expectOneRow(db.query(
    `UPDATE payments SET status = 'CANCELLED', updated_at = clock_timestamp()
     WHERE id = $1 AND status = 'CREATED'`, [id],
  ));
}

export async function insertTransaction(db: Queryable, payment: Payment, transaction: NewTransaction): Promise<void> {
  await db.query(
    `INSERT INTO transactions (id, transaction_no, payment_id, order_id, payment_reference, method,
       amount_minor, currency, completed_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [transaction.id, transaction.transactionNo, payment.id, payment.orderId, transaction.paymentReference,
      transaction.method, payment.amountMinor, payment.currency, transaction.completedAt],
  );
}

export async function findDuePaymentIds(db: Queryable): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM payments WHERE status = 'PROCESSING' AND process_after <= clock_timestamp()
     ORDER BY process_after`,
  );
  return rows.map((row) => row.id);
}

function confirmationValues(id: string, confirmation: Confirmation, nextAction: NextAction | null) {
  const details = JSON.stringify({
    display: confirmation.display, nextAction, correlationId: confirmation.correlationId,
  });
  return [id, confirmation.method, details, confirmation.confirmKey, confirmation.fingerprint];
}

/** Callers hold the row lock and have checked the status, so anything else is a bug and must roll back. */
async function expectOneRow(result: Promise<pg.QueryResult>): Promise<void> {
  if ((await result).rowCount !== 1) {
    throw new Error("The payment was not in the expected state");
  }
}

function toPayment(row: PaymentRow): Payment {
  return {
    id: row.id,
    orderId: row.order_id,
    status: row.status,
    amountMinor: toSafeInteger(row.amount_minor),
    currency: row.currency,
    checkoutTokenHash: row.checkout_token_hash,
    method: row.method,
    display: row.method_details?.display ?? null,
    nextAction: row.method_details?.nextAction ?? null,
    correlationId: row.method_details?.correlationId ?? null,
    confirmKey: row.confirm_key,
    confirmFingerprint: row.confirm_fingerprint,
    processAfter: row.process_after,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    transaction: row.transaction_no !== null && row.payment_reference !== null && row.completed_at !== null
      ? { transactionNo: row.transaction_no, paymentReference: row.payment_reference, completedAt: row.completed_at }
      : null,
  };
}

/** The driver returns BIGINT as text, because JavaScript numbers lose accuracy above 2^53. */
export function toSafeInteger(value: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) {
    throw new Error("The amount is too large to be handled exactly");
  }
  return number;
}

import { toSafeInteger, type Queryable } from "../payments/payment-repository.js";

export interface PageRequest {
  readonly page: number;
  readonly limit: number;
}

interface TransactionRow {
  id: string;
  transaction_no: string;
  payment_id: string;
  order_id: string;
  payment_reference: string;
  method: string;
  amount_minor: string;
  currency: string;
  completed_at: Date;
}

export async function listTransactions(db: Queryable, { page, limit }: PageRequest) {
  const { rows: counts } = await db.query<{ total: number }>("SELECT count(*)::int AS total FROM transactions");
  const { rows } = await db.query<TransactionRow>(
    "SELECT * FROM transactions ORDER BY completed_at DESC, id LIMIT $1 OFFSET $2",
    [limit, (page - 1) * limit],
  );
  return {
    total: counts[0]?.total ?? 0,
    items: rows.map((row) => ({
      transactionId: row.id,
      transactionNo: row.transaction_no,
      paymentId: row.payment_id,
      orderId: row.order_id,
      paymentReference: row.payment_reference,
      method: row.method,
      amountMinor: toSafeInteger(row.amount_minor),
      currency: row.currency,
      completedAt: row.completed_at.toISOString(),
    })),
  };
}

/** Totals up to a cutoff time for reconciliation, and how far event delivery is behind. */
export async function summarise(db: Queryable, before: Date) {
  const { rows } = await db.query<{ count: number; total: string; undelivered: number; oldest: number | null }>(
    `SELECT
       (SELECT count(*)::int FROM transactions WHERE completed_at <= $1) AS count,
       (SELECT coalesce(sum(amount_minor), 0)::text FROM transactions WHERE completed_at <= $1) AS total,
       count(*)::int AS undelivered,
       floor(extract(epoch FROM clock_timestamp() - min(completed_at)))::int AS oldest
     FROM outbox_events JOIN transactions USING (payment_id) WHERE delivered_at IS NULL`,
    [before],
  );
  const row = rows[0];
  if (!row) {
    throw new Error("The summary query returned nothing");
  }
  return {
    transactionCount: row.count,
    totalMinor: toSafeInteger(row.total),
    undeliveredEvents: row.undelivered,
    oldestUndeliveredSeconds: row.oldest,
  };
}

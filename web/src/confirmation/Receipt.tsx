import type { Payment } from "../api/payments";
import type { Order } from "../api/tickets";
import { formatMoney } from "../common/money";
import styles from "./Receipt.module.css";

interface ReceiptProps {
  readonly order: Order;
  readonly payment: Payment;
}

export function Receipt({ order, payment }: ReceiptProps) {
  const { transaction } = payment;
  if (!transaction) {
    return null;
  }
  const rows = [
    ["Transaction ID", transaction.transactionId],
    ["Payment reference", transaction.paymentReference],
    ["Paid on", formatTime(transaction.completedAt)],
    ["Paid with", describeMethod(payment)],
  ] as const;
  return (
    <article className={styles.receipt} aria-label="Receipt">
      <div className={styles.face}>
        <ul className={styles.items} aria-label="Tickets">
          {order.items.map((item) => (
            <li key={item.code}>
              {item.quantity} × {item.name}
            </li>
          ))}
        </ul>
        <p className={styles.total}>{formatMoney(order.totalMinor, order.currency)}</p>
        <p role="status">{order.status === "PAID" ? "Your tickets are confirmed." : "Finalising your tickets…"}</p>
      </div>
      <dl className={styles.stub}>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "long" }).format(new Date(iso));
}

function describeMethod({ method, display }: Payment): string {
  return method === "CARD"
    ? `${display?.["brand"] ?? "Card"} ending ${display?.["last4"] ?? ""}`
    : `${display?.["scheme"] ?? "QR"} QR code`;
}

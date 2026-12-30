import type { ReactNode } from "react";
import { formatMoney } from "../common/money";
import styles from "./OrderSummary.module.css";

export interface SummaryLine {
  readonly code: string;
  readonly name: string;
  readonly quantity: number;
  readonly unitPriceMinor: number;
}

interface OrderSummaryProps {
  readonly lines: readonly SummaryLine[];
  readonly totalMinor: number;
  readonly currency: string;
  readonly children?: ReactNode;
}

export function OrderSummary({ lines, totalMinor, currency, children }: OrderSummaryProps) {
  return (
    <section className="panel stack" aria-labelledby="order-summary">
      <h2 id="order-summary">Your order</h2>
      {lines.length === 0 ? (
        <p className="quiet">No tickets chosen yet.</p>
      ) : (
        <ul className={styles.lines}>
          {lines.map((line) => (
            <li key={line.code}>
              <span>
                {line.quantity} × {line.name}
              </span>
              <span>{formatMoney(line.quantity * line.unitPriceMinor, currency)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className={styles.total}>
        <span>Total</span>
        <span>{formatMoney(totalMinor, currency)}</span>
      </p>
      {children}
    </section>
  );
}

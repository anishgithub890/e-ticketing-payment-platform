import type { TicketType } from "../api/tickets";
import { cx } from "../common/cx";
import { formatMoney } from "../common/money";
import { QuantityStepper } from "./QuantityStepper";
import styles from "./TicketCard.module.css";

/** The server's limit for one ticket type in one order. */
export const MAX_PER_TYPE = 10;
const LOW_STOCK = 10;

interface TicketCardProps {
  readonly ticket: TicketType;
  readonly quantity: number;
  readonly isLocked: boolean;
  readonly onChange: (quantity: number) => void;
}

export function TicketCard({ ticket, quantity, isLocked, onChange }: TicketCardProps) {
  return (
    <li className={cx(styles.ticket, styles[ticket.code.toLowerCase()])}>
      <div className={styles.face}>
        <h2>{ticket.name}</h2>
        <p className={styles.price}>{formatMoney(ticket.priceMinor, ticket.currency)}</p>
      </div>
      <div className={styles.stub}>
        <QuantityStepper
          ticketName={ticket.name}
          quantity={quantity}
          max={Math.min(MAX_PER_TYPE, ticket.available)}
          isLocked={isLocked}
          onChange={onChange}
        />
        <p className={styles.stock}>{stockText(ticket.available, quantity)}</p>
      </div>
    </li>
  );
}

function stockText(available: number, quantity: number): string {
  if (available <= 0) {
    return "Sold out";
  }
  if (available < quantity || available < LOW_STOCK) {
    return `Only ${String(available)} left`;
  }
  return quantity === MAX_PER_TYPE ? "10 is the most per order" : `${String(available)} available`;
}

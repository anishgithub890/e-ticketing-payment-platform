import type { OrderTickets } from "../../api/tickets";
import { formatMoney } from "../../common/money";
import { formatTime } from "../../common/time";

/** One ticket as people read it. The page, the print and the PDF all show exactly this. */
export interface AdmissionPass {
  readonly ticketNo: string;
  readonly code: string;
  readonly category: string;
  readonly position: string;
  readonly price: string;
  readonly admissionCode: string;
  readonly facts: readonly (readonly [label: string, value: string])[];
}

const STATUS_NAMES: Readonly<Record<string, string>> = { VALID: "Valid" };

/** Orders from before tickets existed have no stored transaction, so the payment's own is used for them. */
export function toPasses(order: OrderTickets, paymentTransactionNo: string): AdmissionPass[] {
  return order.tickets.map((ticket) => ({
    ticketNo: ticket.ticketNo,
    code: ticket.code,
    category: ticket.name,
    position: `Ticket ${String(ticket.sequenceNo)} of ${String(order.tickets.length)}`,
    price: formatMoney(ticket.unitPriceMinor, order.currency),
    admissionCode: ticket.admissionCode,
    facts: [
      ["Order reference", order.orderId],
      ["Transaction ID", order.transactionNo ?? paymentTransactionNo],
      ["Issued", formatTime(ticket.issuedAt)],
      ["Status", STATUS_NAMES[ticket.status] ?? ticket.status],
    ],
  }));
}

import type { ComponentType } from "react";
import type { Payment } from "../../api/payments";
import { card } from "./card";
import { GeneralWaitingPanel } from "./GeneralWaitingPanel";
import type { PaymentMethod, PaymentOption, WaitingPanelProps } from "./payment-method";
import { qr } from "./qr";

/** A new way to pay needs its own definition and one entry here. The first option is preselected. */
const METHODS: readonly PaymentMethod[] = [card, qr];

export const PAYMENT_OPTIONS = METHODS.flatMap((method) => method.options) as [PaymentOption, ...PaymentOption[]];

const find = (payment: Payment) => METHODS.find(({ method }) => method === payment.method);

export function waitingPanelFor(payment: Payment): ComponentType<WaitingPanelProps> {
  return find(payment)?.WaitingPanel ?? GeneralWaitingPanel;
}

/** A method that these pages do not know yet is shown by its name, so BANK_TRANSFER becomes "Bank transfer". */
export function describePayment(payment: Payment): string {
  const known = find(payment);
  if (known) {
    return known.describe(payment.display ?? {});
  }
  const name = (payment.method ?? "Unknown").replaceAll("_", " ").toLowerCase();
  return name.charAt(0).toUpperCase() + name.slice(1);
}

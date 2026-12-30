import type { ComponentType } from "react";
import type { Payment } from "../../api/payments";

export type PaymentDetails = Readonly<Record<string, unknown>>;

export interface MethodFormProps {
  /** Ready to show, such as "AED 700.00". */
  readonly amount: string;
  readonly isWorking: boolean;
  readonly onPay: (details: PaymentDetails) => void;
}

export interface WaitingPanelProps {
  readonly payment: Payment;
  readonly clockOffsetMs: number;
}

/** One choice in the list. A method can offer several, as QR does with UPI and QRIS. */
export interface PaymentOption {
  readonly id: string;
  readonly label: string;
  /** The method name of the Payment Service. */
  readonly method: string;
  readonly Form: ComponentType<MethodFormProps>;
}

/** All that the web pages need to know about one way to pay. */
export interface PaymentMethod {
  readonly method: string;
  readonly options: readonly PaymentOption[];
  /** For the receipt, such as "VISA ending 4242". */
  readonly describe: (display: Readonly<Record<string, string>>) => string;
  /** Shown while the payment is pending. Without it, a general panel is used. */
  readonly WaitingPanel?: ComponentType<WaitingPanelProps>;
}

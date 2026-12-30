export type PaymentStatus = "CREATED" | "PROCESSING" | "SUCCEEDED" | "CANCELLED";

/** Details that are safe to store and show, such as card brand and last four digits. */
export type SafeDetails = Readonly<Record<string, string>>;

/** What the customer has to do while the payment is pending. */
export interface NextAction {
  readonly type: string;
  readonly payload: string;
}

export interface TransactionRecord {
  readonly transactionNo: string;
  readonly paymentReference: string;
  readonly completedAt: Date;
}

/** Facts fixed for good when the payment is registered. */
export interface Registration {
  readonly orderId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly expiresAt: Date;
  readonly checkoutTokenHash: Buffer;
}

export interface Payment extends Registration {
  readonly id: string;
  readonly status: PaymentStatus;
  readonly createdAt: Date;
  readonly method: string | null;
  readonly display: SafeDetails | null;
  readonly nextAction: NextAction | null;
  readonly confirmKey: string | null;
  readonly confirmFingerprint: Buffer | null;
  /** The request that confirmed the payment, so a later event can be traced back to it. */
  readonly correlationId: string | null;
  readonly processAfter: Date | null;
  readonly transaction: TransactionRecord | null;
}

import { z } from "zod";
import { ApiError } from "../../common/api-error.js";
import type { SafeDetails } from "../payment.js";
import { createReference, type PayableAmount, type PaymentMethodHandler, type StartResult } from "./payment-method-handler.js";

const SCHEMES = ["UPI", "QRIS"] as const;
const qrSchema = z.strictObject({ scheme: z.enum(SCHEMES) });
const DELAY_MS = 8000;

/** Shows a simulated QR code and succeeds after a fixed delay, as if the customer had scanned it. */
export class QrPaymentHandler implements PaymentMethodHandler {
  readonly method = "QR";
  readonly examples = SCHEMES.map((scheme) => ({ summary: `${scheme} QR code`, details: { scheme } }));

  constructor(private readonly delayMs = DELAY_MS) {}

  validate(details: Readonly<Record<string, unknown>>): SafeDetails {
    const qr = qrSchema.safeParse(details);
    if (!qr.success) {
      throw new ApiError(422, "UNSUPPORTED_METHOD", "Choose UPI or QRIS.");
    }
    return { scheme: qr.data.scheme };
  }

  start(payment: PayableAmount, details: SafeDetails): StartResult {
    return {
      outcome: "pending",
      delayMs: this.delayMs,
      nextAction: { type: "SHOW_QR", payload: simulatedPayload(payment, details) },
    };
  }

  complete(_payment: PayableAmount, details: SafeDetails): { paymentReference: string } {
    return { paymentReference: createReference(details["scheme"] ?? this.method) };
  }
}

/** Not a real UPI or QRIS code on purpose, so that no banking app can act on it. */
function simulatedPayload(payment: PayableAmount, details: SafeDetails): string {
  const amount = (payment.amountMinor / 100).toFixed(2);
  return `SIMULATION:${details["scheme"] ?? ""}:${payment.id}:${payment.currency}:${amount}`;
}

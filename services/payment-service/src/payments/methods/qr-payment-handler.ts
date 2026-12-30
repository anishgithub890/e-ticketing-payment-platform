import { z } from "zod";
import { ApiError } from "../../common/api-error.js";
import type { Payment, SafeDetails } from "../payment.js";
import { createReference, type PaymentMethodHandler, type StartResult } from "./payment-method-handler.js";

const qrSchema = z.strictObject({ scheme: z.enum(["UPI", "QRIS"]) });
const DELAY_MS = 8000;

/** Shows a simulated QR code and succeeds after a fixed delay, as if the customer had scanned it. */
export class QrPaymentHandler implements PaymentMethodHandler {
  readonly method = "QR";

  constructor(private readonly delayMs = DELAY_MS) {}

  validate(details: Readonly<Record<string, unknown>>): SafeDetails {
    const qr = qrSchema.safeParse(details);
    if (!qr.success) {
      throw new ApiError(422, "UNSUPPORTED_METHOD", "Choose UPI or QRIS.");
    }
    return { scheme: qr.data.scheme };
  }

  start(payment: Payment, details: SafeDetails): StartResult {
    return {
      outcome: "pending",
      delayMs: this.delayMs,
      nextAction: { type: "SHOW_QR", payload: simulatedPayload(payment, details) },
    };
  }

  complete(payment: Payment): { paymentReference: string } {
    return { paymentReference: createReference(payment.display?.["scheme"] ?? this.method) };
  }
}

/** Not a real UPI or QRIS code on purpose, so that no banking app can act on it. */
function simulatedPayload(payment: Payment, details: SafeDetails): string {
  const amount = (payment.amountMinor / 100).toFixed(2);
  return `SIMULATION:${details["scheme"] ?? ""}:${payment.id}:${payment.currency}:${amount}`;
}

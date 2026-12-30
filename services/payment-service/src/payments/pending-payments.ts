import type { FastifyBaseLogger } from "fastify";
import { logStatus } from "./payment-log.js";
import type { PaymentService } from "./payment-service.js";

/** Completes every payment whose waiting time is over. Due times are stored, so a restart loses nothing. */
export async function completeDuePayments(payments: PaymentService, log: FastifyBaseLogger): Promise<number> {
  let completed = 0;
  for (const paymentId of await payments.findDuePaymentIds()) {
    try {
      const payment = await payments.completePending(paymentId);
      if (payment) {
        completed += 1;
        logStatus(log, payment, payment.correlationId);
      }
    } catch (error) {
      // One broken payment must not keep the others waiting. It is tried again on the next run.
      log.error({ err: error, paymentId }, "Could not complete a pending payment");
    }
  }
  return completed;
}

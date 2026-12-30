import type { FastifyBaseLogger } from "fastify";
import type { Payment } from "./payment.js";

/** One line for each step of a payment, with the IDs needed to follow it through all services. */
export function logStatus(log: FastifyBaseLogger, payment: Payment, correlationId: string | null = null): void {
  const context = { orderId: payment.orderId, paymentId: payment.id, status: payment.status };
  // A request's logger already contains the correlation ID.
  log.info(correlationId === null ? context : { ...context, correlationId }, `Payment is ${payment.status}`);
}

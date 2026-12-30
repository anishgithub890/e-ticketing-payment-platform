import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ok } from "../common/api-response.js";
import { readBearerToken } from "../common/credentials.js";
import { errors, idParams, successSchema } from "../common/schemas.js";
import type { Payment } from "./payment.js";
import { logStatus } from "./payment-log.js";
import type { PaymentMethodHandler } from "./methods/payment-method-handler.js";
import type { PaymentService } from "./payment-service.js";

const paymentSchema = z.object({
  paymentId: z.string(),
  status: z.enum(["CREATED", "PROCESSING", "SUCCEEDED", "CANCELLED"]),
  method: z.string().nullable(),
  amountMinor: z.int(),
  currency: z.string(),
  display: z.record(z.string(), z.string()).nullable(),
  nextAction: z.object({ type: z.string(), payload: z.string(), completesAt: z.string() }).nullable(),
  transaction: z.object({
    transactionId: z.string(), paymentReference: z.string(), completedAt: z.string(),
  }).nullable(),
});

/** The description and examples come from the registered handlers, so they cannot become outdated. */
function confirmBody(handlers: readonly PaymentMethodHandler[]) {
  const names = handlers.map((handler) => handler.method).join(", ");
  return z.strictObject({
    method: z.string().max(32).describe(`One of: ${names}.`),
    details: z.record(z.string(), z.unknown()).describe("Depends on the method, see the examples."),
  }).meta({
    "x-examples": Object.fromEntries(handlers.flatMap(({ method, examples }) =>
      examples.map(({ summary, details }, index) => [`${method}-${String(index + 1)}`, { summary, value: { method, details } }]))),
  });
}

const security = [{ checkoutToken: [] }];

export function registerPublicRoutes(
  app: FastifyInstance, payments: PaymentService, handlers: readonly PaymentMethodHandler[], confirmsPerMinute: number,
): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.post("/api/payments/:id/confirm", {
    config: { rateLimit: { max: confirmsPerMinute, timeWindow: "1 minute" } },
    schema: {
      summary: "Pay by card or QR",
      security,
      params: idParams,
      headers: z.object({ "idempotency-key": z.guid() }),
      body: confirmBody(handlers),
      response: { 200: successSchema(paymentSchema), ...errors(400, 401, 404, 409, 422, 429, 503) },
    },
  }, async (request, reply) => {
    void reply.header("cache-control", "no-store");
    const payment = await payments.confirm({
      paymentId: request.params.id,
      token: readBearerToken(request),
      confirmKey: request.headers["idempotency-key"],
      method: request.body.method,
      details: request.body.details,
      correlationId: request.id,
    });
    logStatus(request.log, payment);
    return ok(toResponse(payment));
  });

  routes.get("/api/payments/:id", {
    schema: {
      summary: "Payment status",
      security,
      params: idParams,
      response: { 200: successSchema(paymentSchema), ...errors(400, 401, 404, 503) },
    },
  }, async (request, reply) => {
    void reply.header("cache-control", "no-store");
    return ok(toResponse(await payments.view(request.params.id, readBearerToken(request))));
  });
}

function toResponse(payment: Payment): z.infer<typeof paymentSchema> {
  const { nextAction, processAfter, transaction } = payment;
  return {
    paymentId: payment.id,
    status: payment.status,
    method: payment.method,
    amountMinor: payment.amountMinor,
    currency: payment.currency,
    display: payment.display,
    nextAction: payment.status === "PROCESSING" && nextAction && processAfter
      ? { ...nextAction, completesAt: processAfter.toISOString() }
      : null,
    transaction: transaction && {
      transactionId: transaction.transactionNo,
      paymentReference: transaction.paymentReference,
      completedAt: transaction.completedAt.toISOString(),
    },
  };
}

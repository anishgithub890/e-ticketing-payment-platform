import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type pg from "pg";
import { z } from "zod";
import { ok } from "../common/api-response.js";
import { requireTicketService } from "../common/credentials.js";
import { errors, idParams, successSchema } from "../common/schemas.js";
import { listTransactions, summarise } from "../reports/payment-reports.js";
import { logStatus } from "./payment-log.js";
import type { PaymentService } from "./payment-service.js";

const registrationBody = z.strictObject({
  amountMinor: z.int().positive(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  // The database keeps whole seconds. A fraction would be rounded and then never match a repeat.
  expiresAt: z.iso.datetime({ offset: true })
    .refine((value) => new Date(value).getTime() % 1000 === 0, "Use whole seconds"),
  checkoutTokenHash: z.string().regex(/^[0-9a-fA-F]{64}$/),
});

const registeredSchema = successSchema(z.object({ paymentId: z.string(), status: z.string() }));

const transactionSchema = z.object({
  transactionId: z.string(), transactionNo: z.string(), paymentId: z.string(), orderId: z.string(),
  paymentReference: z.string(), method: z.string(), amountMinor: z.int(), currency: z.string(), completedAt: z.string(),
});

const summarySchema = z.object({
  transactionCount: z.int(), totalMinor: z.int(), undeliveredEvents: z.int(),
  oldestUndeliveredSeconds: z.int().nullable(),
});

const security = [{ clientId: [], clientSecret: [] }];

/** Routes for the Ticket Service. The gateway does not expose them, and they need credentials as well. */
export function registerInternalRoutes(
  app: FastifyInstance, payments: PaymentService, pool: pg.Pool, ticketSecretHash: Buffer,
): void {
  void app.register((scope, _options, done) => {
    scope.addHook("onRequest", requireTicketService(ticketSecretHash));
    registerPaymentRoutes(scope, payments);
    registerReportRoutes(scope, pool);
    done();
  }, { prefix: "/internal" });
}

function registerPaymentRoutes(app: FastifyInstance, payments: PaymentService): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.put("/payments/by-order/:orderId", {
    schema: {
      summary: "Register the payment for an order",
      security,
      params: z.object({ orderId: z.guid() }),
      body: registrationBody,
      response: { 200: registeredSchema, 201: registeredSchema, ...errors(400, 401, 409, 503) },
    },
  }, async (request, reply) => {
    const { payment, isNew } = await payments.register({
      orderId: request.params.orderId,
      amountMinor: request.body.amountMinor,
      currency: request.body.currency,
      expiresAt: new Date(request.body.expiresAt),
      checkoutTokenHash: Buffer.from(request.body.checkoutTokenHash, "hex"),
    });
    logStatus(request.log, payment);
    return reply.code(isNew ? 201 : 200).send(ok({ paymentId: payment.id, status: payment.status }));
  });

  routes.post("/payments/:id/cancel", {
    schema: {
      summary: "Cancel a payment that was not started",
      security,
      params: idParams,
      response: { 200: registeredSchema, ...errors(400, 401, 404, 409, 503) },
    },
  }, async (request) => {
    const payment = await payments.cancel(request.params.id);
    logStatus(request.log, payment);
    return ok({ paymentId: payment.id, status: payment.status });
  });
}

function registerReportRoutes(app: FastifyInstance, pool: pg.Pool): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.get("/transactions", {
    schema: {
      summary: "Transactions, newest first",
      security,
      querystring: z.strictObject({
        page: z.coerce.number().int().min(1).max(1_000_000).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
      }),
      response: {
        200: successSchema(
          z.array(transactionSchema), z.object({ total: z.int(), page: z.int(), limit: z.int() })),
        ...errors(400, 401, 503),
      },
    },
  }, async (request) => {
    const { total, items } = await listTransactions(pool, request.query);
    return ok(items, { total, ...request.query });
  });

  routes.get("/summary", {
    schema: {
      summary: "Totals up to a cutoff time, and undelivered events",
      security,
      querystring: z.strictObject({ before: z.iso.datetime({ offset: true }) }),
      response: { 200: successSchema(summarySchema), ...errors(400, 401, 503) },
    },
  }, async (request) => ok(await summarise(pool, new Date(request.query.before))));
}

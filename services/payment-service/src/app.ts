import { randomUUID } from "node:crypto";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import Fastify, { LogController, type FastifyInstance, type FastifyServerOptions } from "fastify";
import { jsonSchemaTransform, serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import type pg from "pg";
import { ApiError } from "./common/api-error.js";
import { registerErrorHandling } from "./common/error-handler.js";
import { registerHealthRoutes } from "./health-routes.js";
import { registerInternalRoutes } from "./payments/internal-routes.js";
import type { HandlerRegistry } from "./payments/methods/payment-method-handler.js";
import type { PaymentService } from "./payments/payment-service.js";
import { registerPublicRoutes } from "./payments/public-routes.js";

const BODY_LIMIT_BYTES = 16 * 1024;
const SAFE_CORRELATION_ID = /^[A-Za-z0-9-]{1,64}$/;

export interface AppDependencies {
  readonly pool: pg.Pool;
  readonly payments: PaymentService;
  readonly handlers: HandlerRegistry;
  readonly ticketSecretHash: Buffer;
  /** Payment attempts per minute from one visitor address. */
  readonly confirmsPerMinute: number;
  readonly logger?: FastifyServerOptions["logger"];
}

export async function buildApp(dependencies: AppDependencies): Promise<FastifyInstance> {
  const { pool, payments, handlers, ticketSecretHash, confirmsPerMinute, logger = true } = dependencies;
  const app = Fastify({
    logger,
    bodyLimit: BODY_LIMIT_BYTES,
    // Only the proxy directly in front is trusted. It adds the visitor address last,
    // so anything a visitor sends in that header is ignored.
    trustProxy: (_address, hop) => hop === 0,
    logController: new LogController({ requestIdLogLabel: "correlationId" }),
    // Only a safe format is accepted, because the value is written to logs.
    genReqId: (request) => {
      const received = request.headers["x-correlation-id"];
      return typeof received === "string" && SAFE_CORRELATION_ID.test(received) ? received : randomUUID();
    },
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.addHook("onRequest", async (request, reply) => {
    void reply.header("x-correlation-id", request.id);
    return Promise.resolve();
  });
  registerErrorHandling(app);
  await app.register(swagger, {
    openapi: {
      info: { title: "Payment Service", version: "1.0.0" },
      components: {
        securitySchemes: {
          checkoutToken: { type: "http", scheme: "bearer" },
          clientId: { type: "apiKey", in: "header", name: "X-Client-Id" },
          clientSecret: { type: "apiKey", in: "header", name: "X-Client-Secret" },
        },
      },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () =>
      new ApiError(429, "TOO_MANY_REQUESTS", "Too many requests. Please wait a minute and try again."),
  });
  registerHealthRoutes(app, pool);
  registerPublicRoutes(app, payments, handlers.list(), confirmsPerMinute);
  registerInternalRoutes(app, payments, pool, ticketSecretHash);
  await app.ready();
  return app;
}

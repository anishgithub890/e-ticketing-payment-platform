import { randomUUID } from "node:crypto";
import swagger from "@fastify/swagger";
import Fastify, { LogController, type FastifyInstance, type FastifyServerOptions } from "fastify";
import { jsonSchemaTransform, serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import type pg from "pg";
import { registerErrorHandling } from "./common/error-handler.js";
import { registerHealthRoutes } from "./health-routes.js";
import { registerInternalRoutes } from "./payments/internal-routes.js";
import type { PaymentService } from "./payments/payment-service.js";
import { registerPublicRoutes } from "./payments/public-routes.js";

const BODY_LIMIT_BYTES = 16 * 1024;
const SAFE_CORRELATION_ID = /^[A-Za-z0-9-]{1,64}$/;

export interface AppDependencies {
  readonly pool: pg.Pool;
  readonly payments: PaymentService;
  readonly ticketSecretHash: Buffer;
  readonly logger?: FastifyServerOptions["logger"];
}

export async function buildApp(dependencies: AppDependencies): Promise<FastifyInstance> {
  const { pool, payments, ticketSecretHash, logger = true } = dependencies;
  const app = Fastify({
    logger,
    bodyLimit: BODY_LIMIT_BYTES,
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
  registerHealthRoutes(app, pool);
  registerPublicRoutes(app, payments);
  registerInternalRoutes(app, payments, pool, ticketSecretHash);
  await app.ready();
  return app;
}

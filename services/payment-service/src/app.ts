import Fastify, { type FastifyInstance } from "fastify";
import { fail, ok } from "./api-response.js";

export interface AppDependencies {
  /** Resolves when the service's own database answers, rejects otherwise. */
  readonly pingDatabase: () => Promise<unknown>;
  readonly logger?: boolean;
}

export function buildApp({ pingDatabase, logger = true }: AppDependencies): FastifyInstance {
  const app = Fastify({ logger });

  app.get("/health/live", () => ok({ status: "live" }));

  app.get("/health/ready", async (request, reply) => {
    try {
      await pingDatabase();
      return ok({ status: "ready" });
    } catch (error) {
      request.log.error({ err: error }, "Readiness check failed");
      return reply.code(503).send(fail("NOT_READY", "The database is not reachable."));
    }
  });

  return app;
}

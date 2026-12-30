import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { fail, ok } from "./common/api-response.js";

export function registerHealthRoutes(app: FastifyInstance, pool: Pick<pg.Pool, "query">): void {
  app.get("/health/live", { schema: { hide: true } }, () => ok({ status: "live" }));

  app.get("/health/ready", { schema: { hide: true } }, async (request, reply) => {
    try {
      await pool.query("SELECT 1");
      return ok({ status: "ready" });
    } catch (error) {
      request.log.error({ err: error }, "Readiness check failed");
      return reply.code(503).send(fail("NOT_READY", "The database is not reachable."));
    }
  });
}

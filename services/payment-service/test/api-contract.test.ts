import { readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { errorOf, useTestApp } from "./support/test-app.js";

const contractFile = new URL("../../../contracts/payment-service.json", import.meta.url);
const { context } = useTestApp();

/** After an intended API change, run "npm run contract:update". */
test("the published API description is current", () => {
  const actual = `${JSON.stringify(context.app.fastify.swagger(), null, 2)}\n`;
  if (process.env["UPDATE_CONTRACTS"] === "1") {
    writeFileSync(contractFile, actual);
  }

  expect(actual).toBe(readFileSync(contractFile, "utf8"));
});

test("unknown addresses use the shared error shape", async () => {
  const response = await context.app.fastify.inject("/api/payments/x/unknown");

  expect(response.statusCode).toBe(404);
  expect(errorOf(response)).toEqual({ code: "NOT_FOUND", message: "This address does not exist.", details: [] });
});

test("a safe correlation ID is kept and an unsafe one is replaced", async () => {
  const send = (id: string) =>
    context.app.fastify.inject({ url: "/health/live", headers: { "x-correlation-id": id } });

  expect((await send("request-123")).headers["x-correlation-id"]).toBe("request-123");
  expect((await send("bad value{}")).headers["x-correlation-id"]).not.toBe("bad value{}");
});

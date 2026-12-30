import { describe, expect, test } from "vitest";
import { errorOf, TestApp } from "./support/test-app.js";

const UNREACHABLE = "postgres://payment_app:x@127.0.0.1:1/payment_db";

describe("when the database is down", () => {
  test("live is still ok, and ready returns 503 without details", async () => {
    const app = await TestApp.start([], UNREACHABLE);

    const live = await app.fastify.inject("/health/live");
    const ready = await app.fastify.inject("/health/ready");
    await app.stop();

    expect(live.statusCode).toBe(200);
    expect(ready.statusCode).toBe(503);
    expect(errorOf(ready).code).toBe("NOT_READY");
    expect(ready.body).not.toContain("127.0.0.1");
  });

  test("requests get 503 so that callers try again", async () => {
    const app = await TestApp.start([], UNREACHABLE);

    const response = await app.internal("GET", "/transactions");
    await app.stop();

    expect(response.statusCode).toBe(503);
    expect(errorOf(response).code).toBe("SERVICE_BUSY");
  });
});

test("ready returns ok when the database answers", async () => {
  const app = await TestApp.start();

  const response = await app.fastify.inject("/health/ready");
  await app.stop();

  expect(response.json()).toEqual({ success: true, data: { status: "ready" }, error: null, meta: null });
});

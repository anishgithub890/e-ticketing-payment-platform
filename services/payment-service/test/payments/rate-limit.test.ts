import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { CARD, errorOf, TestApp } from "../support/test-app.js";

let app: TestApp;

beforeAll(async () => {
  app = await TestApp.start([], undefined, 2);
});

afterAll(() => app.stop());

test("limits one visitor's payment attempts without affecting others", async () => {
  const order = await app.register();
  const confirmFrom = (forwardedFor: string) => app.fastify.inject({
    method: "POST",
    url: `/api/payments/${order.paymentId}/confirm`,
    headers: { authorization: "Bearer wrong", "idempotency-key": randomUUID(), "x-forwarded-for": forwardedFor },
    payload: CARD,
  });

  const first = await confirmFrom("10.0.0.1");
  await confirmFrom("10.0.0.1");
  const third = await confirmFrom("10.0.0.1");
  // The first part is what a visitor could send. Only the last one comes from the proxy.
  const disguised = await confirmFrom("10.9.9.9, 10.0.0.1");
  const other = await confirmFrom("10.0.0.2");

  expect([first, third, disguised, other].map((response) => response.statusCode)).toEqual([404, 429, 429, 404]);
  expect(errorOf(third).code).toBe("TOO_MANY_REQUESTS");
  expect(Number(third.headers["retry-after"])).toBeGreaterThan(0);
});

import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { CARD, dataOf, errorOf, secondsFromNow, useTestApp } from "../support/test-app.js";

const { context, count } = useTestApp();

describe("registering a payment", () => {
  test("key test 16: repeating it returns the same payment, and any changed field is refused", async () => {
    const order = await context.app.register();
    const put = (changes: object) => context.app.internal(
      "PUT", `/payments/by-order/${order.orderId}`, { ...order.registration, ...changes });

    const repeated = await put({});
    const changed = await Promise.all([
      put({ amountMinor: 1 }),
      put({ currency: "USD" }),
      put({ expiresAt: secondsFromNow(900) }),
      put({ checkoutTokenHash: "0".repeat(64) }),
    ]);

    expect(repeated.statusCode).toBe(200);
    expect(dataOf(repeated).paymentId).toBe(order.paymentId);
    expect(changed.map((response) => response.statusCode)).toEqual([409, 409, 409, 409]);
    expect(changed.map((response) => errorOf(response).code)).toEqual(Array(4).fill("REGISTRATION_CONFLICT"));
  });

  test("the same moment written in another time zone is the same registration", async () => {
    const order = await context.app.register({ expiresAt: "2030-01-01T12:00:00+00:00" });

    const response = await context.app.internal("PUT", `/payments/by-order/${order.orderId}`,
      { ...order.registration, expiresAt: "2030-01-01T16:00:00+04:00" });

    expect(response.statusCode).toBe(200);
  });

  test("simultaneous registrations create one payment", async () => {
    const url = `/payments/by-order/${randomUUID()}`;
    const body = {
      amountMinor: 100, currency: "AED", expiresAt: secondsFromNow(600), checkoutTokenHash: "0".repeat(64),
    };

    const responses = await Promise.all(Array.from({ length: 20 }, () => context.app.internal("PUT", url, body)));

    expect(new Set(responses.map((response) => dataOf(response).paymentId)).size).toBe(1);
    expect(responses.filter((response) => response.statusCode === 201)).toHaveLength(1);
    expect(await count("payments")).toBe(1);
  });

  test("key test 18: an order past its deadline can be registered and cancelled, and never paid", async () => {
    const order = await context.app.register({ expiresAt: secondsFromNow(-60) });

    const cancelled = await context.app.cancel(order);
    const late = await context.app.internal("PUT", `/payments/by-order/${order.orderId}`, order.registration);
    const paid = await context.app.confirm(order, CARD);

    expect(dataOf(cancelled)).toEqual({ paymentId: order.paymentId, status: "CANCELLED" });
    expect(dataOf(late)).toEqual({ paymentId: order.paymentId, status: "CANCELLED" });
    expect(errorOf(paid).code).toBe("PAYMENT_EXPIRED");
    expect(await count("transactions")).toBe(0);
  });

  test.each([
    { amountMinor: 0 }, { amountMinor: -1 }, { amountMinor: 1.5 }, { amountMinor: "100" }, { amountMinor: 2 ** 53 },
    { currency: "aed" }, { expiresAt: "tomorrow" }, { expiresAt: "2030-01-01T00:00:00.500Z" },
    { checkoutTokenHash: "abc" }, { extra: 1 },
  ])("invalid values are refused: %j", async (changes) => {
    const response = await context.app.internal("PUT", `/payments/by-order/${randomUUID()}`, {
      amountMinor: 100, currency: "AED", expiresAt: secondsFromNow(60), checkoutTokenHash: "0".repeat(64), ...changes,
    });

    expect(response.statusCode).toBe(400);
    expect(await count("payments")).toBe(0);
  });
});

describe("internal routes need the Ticket Service's credentials", () => {
  test.each([
    { "x-client-secret": "wrong" }, { "x-client-secret": "" }, { "x-client-id": "payment-service" },
  ])("%j is refused", async (headers) => {
    const id = randomUUID();
    const responses = await Promise.all([
      context.app.internal("PUT", `/payments/by-order/${id}`, {}, headers),
      context.app.internal("POST", `/payments/${id}/cancel`, undefined, headers),
      context.app.internal("GET", "/transactions", undefined, headers),
      context.app.internal("GET", "/summary?before=2030-01-01T00:00:00Z", undefined, headers),
    ]);

    expect(responses.map((response) => response.statusCode)).toEqual([401, 401, 401, 401]);
  });
});

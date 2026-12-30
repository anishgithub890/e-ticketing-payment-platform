import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import { CARD, changeHistory, dataOf, errorOf, QR, secondsFromNow, useTestApp } from "../support/test-app.js";

const { context, owner, count, passDeadline } = useTestApp();
const cardWith = (changes: object) => ({ ...CARD, details: { ...CARD.details, ...changes } });

describe("paying by card", () => {
  test("succeeds at once with a transaction ID, reference and time", async () => {
    const order = await context.app.register();

    const response = await context.app.confirm(order, CARD);

    const payment = dataOf(response);
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(payment).toMatchObject({
      status: "SUCCEEDED", method: "CARD", amountMinor: 70000, nextAction: null,
      display: { brand: "VISA", last4: "4242" },
    });
    expect(payment.transaction?.transactionId).toMatch(/^TXN-[0-9A-Z]{16}$/);
    expect(payment.transaction?.paymentReference).toMatch(/^CARD-[0-9A-Z]{16}$/);
    expect(Math.abs(Date.parse(payment.transaction?.completedAt ?? "") - Date.now())).toBeLessThan(5000);
    expect(dataOf(await context.app.view(order))).toEqual(payment);
  });

  test("writes the transaction and one event for each receiver together", async () => {
    const order = await context.app.register();

    const payment = dataOf(await context.app.confirm(order, CARD));

    const { rows } = await owner.query<{ destination: string; payload: Record<string, unknown> }>(
      "SELECT destination, payload FROM outbox_events ORDER BY destination");
    expect(rows.map((row) => row.destination)).toEqual(["ledger", "ticket"]);
    expect(rows[0]?.payload).toEqual(rows[1]?.payload);
    expect(rows[0]?.payload).toMatchObject({
      type: "payment.succeeded",
      occurredAt: payment.transaction?.completedAt,
      data: {
        paymentId: order.paymentId, orderId: order.orderId, amountMinor: 70000, currency: "AED", method: "CARD",
        transactionNo: payment.transaction?.transactionId,
      },
    });
  });

  test("key test 3: 20 simultaneous confirms with different keys make one transaction", async () => {
    const order = await context.app.register();

    const responses = await Promise.all(Array.from({ length: 20 }, () => context.app.confirm(order, CARD)));

    expect(responses.filter((response) => response.statusCode === 200)).toHaveLength(1);
    expect(responses.filter((response) => response.statusCode === 409)).toHaveLength(19);
    expect(await count("transactions")).toBe(1);
    expect(await count("outbox_events")).toBe(2);
  });

  test("20 simultaneous retries with one key all get the same result", async () => {
    const order = await context.app.register();
    const key = randomUUID();

    const responses = await Promise.all(Array.from({ length: 20 }, () => context.app.confirm(order, CARD, key)));

    expect(new Set(responses.map((response) => response.body)).size).toBe(1);
    expect(responses[0]?.statusCode).toBe(200);
    expect(await count("transactions")).toBe(1);
  });

  test("a refused card saves nothing, so the same key works with a corrected card", async () => {
    const order = await context.app.register();
    const key = randomUUID();

    const refused = await context.app.confirm(order, cardWith({ number: "4242424242424241" }), key);
    const accepted = await context.app.confirm(order, CARD, key);

    expect(refused.statusCode).toBe(422);
    expect(errorOf(refused)).toMatchObject({ code: "INVALID_CARD", details: ["Check the card number."] });
    expect(accepted.statusCode).toBe(200);
  });

  test("reusing a key with another card or method is refused", async () => {
    const order = await context.app.register();
    const key = randomUUID();
    await context.app.confirm(order, CARD, key);

    const otherCard = await context.app.confirm(order, cardWith({ number: "5555555555554444" }), key);
    const otherMethod = await context.app.confirm(order, QR, key);
    const otherKey = await context.app.confirm(order, CARD);

    expect(errorOf(otherCard).code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect(errorOf(otherMethod).code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect(errorOf(otherKey).code).toBe("PAYMENT_ALREADY_CONFIRMED");
  });
});

describe("the deadline", () => {
  test("key test 14: paying after it is refused even before the payment is cancelled", async () => {
    const order = await context.app.register({ expiresAt: secondsFromNow(-1) });

    const response = await context.app.confirm(order, CARD);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe("PAYMENT_EXPIRED");
    expect(dataOf(await context.app.view(order)).status).toBe("CREATED");
  });

  test("key test 15: retrying a successful payment after it returns the original success", async () => {
    const order = await context.app.register();
    const key = randomUUID();
    const original = await context.app.confirm(order, CARD, key);
    await passDeadline(order);

    const retried = await context.app.confirm(order, CARD, key);

    expect(retried.statusCode).toBe(200);
    expect(retried.body).toBe(original.body);
  });

  test("a retry returns the original success even if the card has expired since", async () => {
    const order = await context.app.register();
    const key = randomUUID();
    await context.app.confirm(order, CARD, key);
    await changeHistory(owner, "UPDATE transactions SET completed_at = '2020-01-31T23:59:59Z'");

    const retried = await context.app.confirm(order, cardWith({ expiryMonth: 1, expiryYear: 2020 }), key);

    expect(retried.statusCode).toBe(200);
  });

  test("counts from the moment the payment is locked, not from when the request arrived", async () => {
    const order = await context.app.register({ expiresAt: secondsFromNow(1) });
    const blocker = await owner.connect();
    await blocker.query("BEGIN");
    await blocker.query("SELECT 1 FROM payments WHERE id = $1 FOR UPDATE", [order.paymentId]);

    const waiting = context.app.confirm(order, CARD);
    await blocker.query("SELECT pg_sleep(2.2)");
    await blocker.query("COMMIT");
    blocker.release();

    expect(errorOf(await waiting).code).toBe("PAYMENT_EXPIRED");
  });
});

describe("cancelling", () => {
  test("can be repeated, but is refused once the customer has started to pay", async () => {
    const [unpaid, paid, pending] = [
      await context.app.register(), await context.app.register(), await context.app.register()];
    await context.app.confirm(paid, CARD);
    await context.app.confirm(pending, QR);

    expect((await context.app.cancel(unpaid)).statusCode).toBe(200);
    expect((await context.app.cancel(unpaid)).statusCode).toBe(200);
    expect((await context.app.cancel(paid)).statusCode).toBe(409);
    expect((await context.app.cancel(pending)).statusCode).toBe(409);
    expect((await context.app.cancel({ ...paid, paymentId: randomUUID() })).statusCode).toBe(404);
  });

  test("key test 4: when paying and cancelling race, exactly one wins, 100 times", async () => {
    const winners = { paid: 0, cancelled: 0 };
    for (let round = 0; round < 100; round++) {
      const order = await context.app.register();
      // Paying does more work before it takes the lock, so cancelling starts 0 to 9 ms later.
      const cancelLater = setTimeout(round % 10).then(() => context.app.cancel(order));

      const responses = await Promise.all([context.app.confirm(order, CARD), cancelLater]);
      const statuses = responses.map((response) => response.statusCode).sort();

      expect(statuses).toEqual([200, 409]);
      const { status, transaction } = dataOf(await context.app.view(order));
      expect(transaction !== null).toBe(status === "SUCCEEDED");
      winners[status === "SUCCEEDED" ? "paid" : "cancelled"]++;
    }
    expect(await count("transactions")).toBe(winners.paid);
    // Both outcomes must really happen, or the race proves nothing.
    expect(Math.min(winners.paid, winners.cancelled)).toBeGreaterThan(0);
  });
});

describe("access", () => {
  test("a payment is available only with its own token", async () => {
    const [order, other] = [await context.app.register(), await context.app.register()];

    expect((await context.app.view(order, other.token)).statusCode).toBe(404);
    expect((await context.app.confirm(order, CARD, randomUUID(), other.token)).statusCode).toBe(404);
    expect((await context.app.fastify.inject(`/api/payments/${order.paymentId}`)).statusCode).toBe(401);
    expect(await count("transactions")).toBe(0);
  });

  test("viewing ends after 24 hours", async () => {
    const order = await context.app.register();
    await owner.query("UPDATE payments SET created_at = now() - interval '24 hours'");

    expect(errorOf(await context.app.view(order)).code).toBe("CHECKOUT_SESSION_ENDED");
  });

  test.each([
    ["no key", {}, CARD, "IDEMPOTENCY_KEY_REQUIRED"],
    ["a price in the request", { "idempotency-key": randomUUID() }, { ...CARD, amountMinor: 1 }, "INVALID_REQUEST"],
    ["an unknown method", { "idempotency-key": randomUUID() }, { method: "CASH", details: {} }, "UNSUPPORTED_METHOD"],
    ["an unknown QR scheme", { "idempotency-key": randomUUID() }, { method: "QR", details: { scheme: "X" } },
      "UNSUPPORTED_METHOD"],
  ])("%s is refused", async (_name, headers, payload, code) => {
    const order = await context.app.register();

    const response = await context.app.fastify.inject({
      method: "POST", url: `/api/payments/${order.paymentId}/confirm`, payload,
      headers: { authorization: `Bearer ${order.token}`, ...headers },
    });

    expect(errorOf(response).code).toBe(code);
  });
});

test("key test 9: the card number is in no table and no log line, however the request fails", async () => {
  const order = await context.app.register();
  const number = "4242424242424242";
  const send = (payload: string) => context.app.fastify.inject({
    method: "POST", url: `/api/payments/${order.paymentId}/confirm`, payload,
    headers: {
      authorization: `Bearer ${order.token}`, "idempotency-key": randomUUID(), "content-type": "application/json",
    },
  });

  const responses = [
    await send(`{"method":"CARD","details":{"number":"${number}"`),
    await send(`"${number}" oops`),
    await send(JSON.stringify({ ...CARD, number })),
    await send(JSON.stringify(cardWith({ number, expiryYear: 2020 }))),
    await send(JSON.stringify(cardWith({ number, cvv: "987" }))),
    await send(JSON.stringify({ method: number, details: {} })),
    await send(JSON.stringify(cardWith({ number }))),
  ];

  expect(responses.map((response) => response.statusCode)).toEqual([400, 400, 400, 422, 400, 422, 200]);
  const { rows } = await owner.query<{ dump: string }>(
    `SELECT concat((SELECT json_agg(p) FROM payments p), (SELECT json_agg(t) FROM transactions t),
       (SELECT json_agg(o) FROM outbox_events o)) AS dump`);
  const everything = [rows[0]?.dump, ...context.app.logs, ...responses.map((response) => response.body)].join("\n");
  expect(context.app.logs.length).toBeGreaterThan(0);
  expect(everything).toContain("last4");
  expect(everything).not.toContain(number);
  expect(everything).not.toContain(number.replaceAll(/(.{4})(?=.)/g, "$1 "));
  expect(everything).not.toContain(order.token);
});

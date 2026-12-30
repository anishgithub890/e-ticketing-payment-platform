import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { ApiError } from "../../src/common/api-error.js";
import { createReference, type PaymentMethodHandler } from "../../src/payments/methods/payment-method-handler.js";
import { completeDuePayments } from "../../src/payments/pending-payments.js";
import { dataOf, errorOf, useTestApp } from "../support/test-app.js";

/** Requirement T13: a new method is one new handler. No other code and no migration changes. */
const wallet: PaymentMethodHandler = {
  method: "WALLET",
  examples: [{ summary: "Wallet", details: { wallet: "Test Pay" } }],
  validate: (details) => {
    if (typeof details["wallet"] !== "string") {
      throw new ApiError(422, "INVALID_WALLET", "Choose a wallet.");
    }
    return { wallet: details["wallet"] };
  },
  start: () => ({ outcome: "succeeded", paymentReference: createReference("WALLET") }),
};

/** A wallet that the customer has to approve first. */
const slowWallet: PaymentMethodHandler = {
  ...wallet,
  method: "SLOW_WALLET",
  start: () => ({ outcome: "pending", delayMs: 0, nextAction: { type: "OPEN_WALLET", payload: "test-pay://1" } }),
  complete: (_payment, details) => ({ paymentReference: createReference(details["wallet"] === "Test Pay" ? "SLOW" : "?") }),
};

const brokenWallet: PaymentMethodHandler = { ...wallet, method: "BROKEN_WALLET", start: slowWallet.start.bind(slowWallet) };

const { context, count } = useTestApp([wallet, slowWallet, brokenWallet]);
const body = { method: "WALLET", details: { wallet: "Test Pay" } };

interface Recorded {
  readonly event: { data: Record<string, unknown>; occurredAt: string };
  readonly transaction: Record<string, unknown>;
  readonly destinations: string[];
}

/** The transaction and the event as saved, which is what the other two services will receive. */
async function recorded(orderId: string): Promise<Recorded | undefined> {
  const { rows } = await context.app.pool.query<Recorded>(
    `SELECT to_jsonb(t) AS transaction, (array_agg(e.payload))[1] AS event,
       array_agg(e.destination ORDER BY e.destination) AS destinations
     FROM transactions t JOIN outbox_events e USING (payment_id) WHERE t.order_id = $1 GROUP BY t.id`,
    [orderId],
  );
  return rows[0];
}

test("a wallet works by adding only its handler, and uses the standard transaction and events", async () => {
  const order = await context.app.register();

  const payment = dataOf(await context.app.confirm(order, body));

  expect(payment).toMatchObject({ status: "SUCCEEDED", method: "WALLET", display: { wallet: "Test Pay" } });
  const saved = await recorded(order.orderId);
  expect(saved?.destinations).toEqual(["ledger", "ticket"]);
  expect(saved?.transaction).toMatchObject({
    payment_id: order.paymentId, method: "WALLET", amount_minor: 70000, currency: "AED",
    payment_reference: payment.transaction?.paymentReference,
  });
  expect(saved?.event.data).toEqual({
    paymentId: order.paymentId, orderId: order.orderId, transactionId: saved?.transaction["id"],
    transactionNo: payment.transaction?.transactionId, amountMinor: 70000, currency: "AED", method: "WALLET",
  });
  expect(saved?.event.occurredAt).toBe(payment.transaction?.completedAt);
});

test("a wallet gets idempotency without any code of its own", async () => {
  const order = await context.app.register();
  const key = randomUUID();

  const answers = await Promise.all(Array.from({ length: 10 }, () => context.app.confirm(order, body, key)));

  expect(answers.map((answer) => answer.statusCode)).toEqual(Array(10).fill(200));
  expect(new Set(answers.map((answer) => dataOf(answer).transaction?.transactionId)).size).toBe(1);
  expect([await count("transactions"), await count("outbox_events")]).toEqual([1, 2]);
  const other = await context.app.confirm(order, { ...body, details: { wallet: "Other" } }, key);
  expect(errorOf(other).code).toBe("IDEMPOTENCY_KEY_REUSED");
});

test("a wallet that needs approval waits and is then completed like a QR payment", async () => {
  const order = await context.app.register();

  const waiting = dataOf(await context.app.confirm(order, { ...body, method: "SLOW_WALLET" }));
  expect(waiting).toMatchObject({ status: "PROCESSING", nextAction: { type: "OPEN_WALLET" }, transaction: null });
  expect(await count("transactions")).toBe(0);
  await completeDuePayments(context.app.payments, context.app.fastify.log);

  const paid = dataOf(await context.app.view(order));
  expect(paid.status).toBe("SUCCEEDED");
  expect(paid.transaction?.paymentReference).toMatch(/^SLOW-/);
  expect((await recorded(order.orderId))?.destinations).toEqual(["ledger", "ticket"]);
});

test("a handler that can start but never complete a payment takes no money", async () => {
  const order = await context.app.register();

  const response = await context.app.confirm(order, { ...body, method: "BROKEN_WALLET" });

  expect(response.statusCode).toBe(500);
  expect(dataOf(await context.app.view(order)).status).toBe("CREATED");
});

test("the wallet's own checks and the list of methods reach the customer", async () => {
  const order = await context.app.register();

  const invalid = await context.app.confirm(order, { method: "WALLET", details: {} });
  const unknown = await context.app.confirm(order, { method: "CASH", details: {} });

  expect(errorOf(invalid).code).toBe("INVALID_WALLET");
  expect(errorOf(unknown)).toMatchObject({
    code: "UNSUPPORTED_METHOD", details: ["Use one of: CARD, QR, WALLET, SLOW_WALLET, BROKEN_WALLET."],
  });
});

test("the API description lists the wallet by itself", () => {
  expect(JSON.stringify(context.app.fastify.swagger())).toContain('"value":{"method":"WALLET","details":{"wallet":"Test Pay"}}');
});

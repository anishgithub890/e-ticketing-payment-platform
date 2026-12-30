import { expect, test } from "vitest";
import type { PaymentMethodHandler } from "../../src/payments/methods/payment-method-handler.js";
import { dataOf, useTestApp } from "../support/test-app.js";

/** Requirement T13: a new method is one new handler. No other code and no migration changes. */
const wallet: PaymentMethodHandler = {
  method: "WALLET",
  validate: (details) => ({ wallet: String(details["wallet"]) }),
  start: () => ({ outcome: "succeeded", paymentReference: "WALLET-1" }),
  complete: () => ({ paymentReference: "unused" }),
};
const { context, count } = useTestApp([wallet]);

test("a wallet works by adding only its handler", async () => {
  const order = await context.app.register();

  const payment = dataOf(await context.app.confirm(order, { method: "WALLET", details: { wallet: "Test Pay" } }));

  expect(payment).toMatchObject({
    status: "SUCCEEDED", method: "WALLET", display: { wallet: "Test Pay" },
    transaction: { paymentReference: "WALLET-1" },
  });
  expect(await count("outbox_events")).toBe(2);
});

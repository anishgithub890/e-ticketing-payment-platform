import { expect, test } from "vitest";
import { HandlerRegistry, type PaymentMethodHandler } from "../../../src/payments/methods/payment-method-handler.js";

const handler = (method: string): PaymentMethodHandler => ({
  method,
  examples: [],
  validate: () => ({}),
  start: () => ({ outcome: "succeeded", paymentReference: "X-1" }),
});

test("finds each registered method", () => {
  const card = handler("CARD");
  const registry = new HandlerRegistry([card, handler("BANK_TRANSFER")]);

  expect(registry.get("CARD")).toBe(card);
  expect(registry.list().map(({ method }) => method)).toEqual(["CARD", "BANK_TRANSFER"]);
});

test("the same method twice is refused, instead of one silently replacing the other", () => {
  expect(() => new HandlerRegistry([handler("CARD"), handler("QR"), handler("CARD")]))
    .toThrow("CARD is registered more than once");
});

test.each(["", "wallet", "BANK TRANSFER", "A".repeat(33)])('"%s" is refused as a name', (method) => {
  expect(() => new HandlerRegistry([handler(method)])).toThrow("not a valid payment method name");
});

test.each(["WALLET", "card", "", "constructor"])('an unsupported method "%s" is answered with the supported ones', (method) => {
  const registry = new HandlerRegistry([handler("CARD"), handler("QR")]);

  expect(() => registry.get(method)).toThrow(expect.objectContaining({
    statusCode: 422, code: "UNSUPPORTED_METHOD", details: ["Use one of: CARD, QR."],
  }));
});

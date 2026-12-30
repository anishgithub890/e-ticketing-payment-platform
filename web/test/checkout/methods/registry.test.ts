import { expect, test } from "vitest";
import { describePayment, PAYMENT_OPTIONS } from "../../../src/checkout/methods/registry";
import { payment } from "../../support/fake-api";

test("offers card first, then both QR schemes", () => {
  expect(PAYMENT_OPTIONS.map(({ id, method, label }) => [id, method, label])).toEqual([
    ["CARD", "CARD", "Card"],
    ["UPI", "QR", "UPI QR"],
    ["QRIS", "QR", "QRIS QR"],
  ]);
});

test.each([
  ["CARD", { brand: "VISA", last4: "4242" }, "VISA ending 4242"],
  ["QR", { scheme: "UPI" }, "UPI QR code"],
  ["QR", null, "QR code"],
  ["BANK_TRANSFER", {}, "Bank transfer"],
  [null, null, "Unknown"],
])("%s %o is described as %s", (method, display, text) => {
  expect(describePayment(payment({ method, display }))).toBe(text);
});

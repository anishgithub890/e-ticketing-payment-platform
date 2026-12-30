import { describe, expect, test } from "vitest";
import { brandOf, CardPaymentHandler, isCardNumber } from "../../../src/payments/methods/card-payment-handler.js";

const handler = new CardPaymentHandler();
const lastMoment = new Date("2026-12-31T23:59:59.999Z");
const card = { number: "4242424242424242", expiryMonth: 12, expiryYear: 2026 };

const problemOf = (details: Record<string, unknown>): unknown => {
  try {
    return handler.validate(details, lastMoment);
  } catch (error) {
    return error;
  }
};

describe("card numbers", () => {
  test.each([
    ["4242424242424242", "VISA"],
    ["5555555555554444", "MASTERCARD"],
    ["2223003122003222", "MASTERCARD"],
    ["378282246310005", "AMEX"],
    ["6011111111111117", "DISCOVER"],
    ["3530111333300000", "OTHER"],
    ["4222222222222", "VISA"],
  ])("%s is valid and shown as %s", (number, brand) => {
    expect(isCardNumber(number)).toBe(true);
    expect(brandOf(number)).toBe(brand);
  });

  test.each(["4242424242424241", "42424242424", "42424242424242424242", "4242x24242424242", ""])(
    "%s is refused", (number) => {
      expect(isCardNumber(number)).toBe(false);
    });

  test("spaces and hyphens are allowed", () => {
    expect(handler.validate({ ...card, number: "4242-4242 4242 4242" }, lastMoment)).toEqual({ brand: "VISA", last4: "4242" });
  });
});

describe("expiry date", () => {
  test("a card works until the last moment of its month", () => {
    expect(handler.validate(card, lastMoment)).toEqual({ brand: "VISA", last4: "4242" });
    expect(() => handler.validate(card, new Date("2027-01-01T00:00:00Z"))).toThrow();
  });

  test.each([
    [11, 2026, "This card has expired."],
    [0, 2027, "Check the expiry date."],
    [13, 2027, "Check the expiry date."],
    [12, 27, "Check the expiry date."],
    [12, 2047, "Check the expiry date."],
  ])("%i/%i is refused", (expiryMonth, expiryYear, problem) => {
    expect(problemOf({ ...card, expiryMonth, expiryYear })).toMatchObject({
      statusCode: 422, code: "INVALID_CARD", details: [problem],
    });
  });
});

test("reports every problem at once without repeating the number", () => {
  const error = problemOf({ number: "1234567890123", expiryMonth: 1, expiryYear: 2020 });

  expect(error).toMatchObject({ details: ["Check the card number.", "This card has expired."] });
  expect(JSON.stringify(error)).not.toContain("1234567890123");
});

test.each([
  {}, { ...card, cvv: "123" }, { ...card, number: 4242424242424242 }, { ...card, expiryMonth: "12" },
  { ...card, expiryMonth: 1.5 },
])("a malformed card is refused (%#)", (details) => {
  expect(problemOf(details)).toMatchObject({ statusCode: 400, code: "INVALID_REQUEST" });
});

test("a card payment finishes at once", () => {
  expect(handler.start()).toMatchObject({ outcome: "succeeded" });
});

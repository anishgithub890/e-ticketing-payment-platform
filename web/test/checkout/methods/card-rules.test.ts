import { expect, test } from "vitest";
import { findCardProblems, formatCardNumber, formatExpiry, parseExpiry, testCard } from "../../../src/checkout/methods/card-rules";

const NOW = new Date("2026-12-30T12:00:00Z");
const VALID = { number: "4242 4242 4242 4242", expiry: "12/26" };

test("accepts valid cards of every length, through the last day of the expiry month", () => {
  const numbers = ["4242 4242 4242 4242", "3782 8224 6310 005", "5555 5555 5555 4444"];

  expect(numbers.map((number) => findCardProblems({ ...VALID, number }, NOW))).toEqual([{}, {}, {}]);
});

test.each([
  [{ ...VALID, number: "" }, { number: "Enter a card number." }],
  [{ ...VALID, number: "4242 4242 4242 4241" }, { number: "This is not a valid card number. Check the digits." }],
  [{ ...VALID, number: "4242" }, { number: "This is not a valid card number. Check the digits." }],
  [{ ...VALID, expiry: "13/30" }, { expiry: "Enter the expiry date as MM/YY." }],
  [{ ...VALID, expiry: "1" }, { expiry: "Enter the expiry date as MM/YY." }],
  [{ ...VALID, expiry: "11/26" }, { expiry: "This card has expired." }],
])("finds the problem in %o", (card, problems) => {
  expect(findCardProblems(card, NOW)).toEqual(problems);
});

test("formats what is typed or pasted", () => {
  expect(formatCardNumber("4242-4242x42424242")).toBe("4242 4242 4242 4242");
  expect(["1", "12", "123", "12/30", "12305"].map(formatExpiry)).toEqual(["1", "12", "12/3", "12/30", "12/30"]);
  expect(parseExpiry("07/31")).toEqual({ expiryMonth: 7, expiryYear: 2031 });
});

test("the offered test card is valid", () => {
  expect(findCardProblems(testCard(NOW), NOW)).toEqual({});
});

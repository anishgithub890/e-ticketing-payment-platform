import { z } from "zod";
import { ApiError } from "../../common/api-error.js";
import type { SafeDetails } from "../payment.js";
import { createReference, type PaymentMethodHandler, type StartResult } from "./payment-method-handler.js";

const cardSchema = z.strictObject({
  number: z.string().max(40),
  expiryMonth: z.int(),
  expiryYear: z.int(),
});

const MAX_YEARS_AHEAD = 20;

const BRANDS: readonly (readonly [string, RegExp])[] = [
  ["VISA", /^4/],
  ["MASTERCARD", /^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/],
  ["AMEX", /^3[47]/],
  ["DISCOVER", /^(6011|65)/],
];

/** Accepts every valid card number. The number is dropped here and never reaches other code. */
export class CardPaymentHandler implements PaymentMethodHandler {
  readonly method = "CARD";
  readonly examples = [
    { summary: "Card", details: { number: "4242 4242 4242 4242", expiryMonth: 12, expiryYear: 2030 } },
  ];

  validate(details: Readonly<Record<string, unknown>>, at: Date): SafeDetails {
    const card = cardSchema.safeParse(details);
    if (!card.success) {
      throw new ApiError(400, "INVALID_REQUEST", "Send the card number, expiry month and expiry year.");
    }
    const number = card.data.number.replaceAll(/[ -]/g, "");
    const problems = [
      ...(isCardNumber(number) ? [] : ["Check the card number."]),
      ...expiryProblems(card.data.expiryMonth, card.data.expiryYear, at),
    ];
    if (problems.length > 0) {
      throw new ApiError(422, "INVALID_CARD", "Please check your card details.", problems);
    }
    return { brand: brandOf(number), last4: number.slice(-4) };
  }

  start(): StartResult {
    return { outcome: "succeeded", paymentReference: createReference("CARD") };
  }
}

/** A card is valid through the last day of its expiry month. */
function expiryProblems(month: number, year: number, at: Date): string[] {
  if (month < 1 || month > 12 || year < 2000 || year > at.getUTCFullYear() + MAX_YEARS_AHEAD) {
    return ["Check the expiry date."];
  }
  const firstInvalidMoment = Date.UTC(year, month);
  return at.getTime() < firstInvalidMoment ? [] : ["This card has expired."];
}

export function isCardNumber(number: string): boolean {
  return /^\d{12,19}$/.test(number) && luhnSum(number) % 10 === 0;
}

/** From the right, every second digit is doubled, and 9 is subtracted from results above 9. */
function luhnSum(number: string): number {
  return Array.from(number)
    .reverse()
    .map((digit, index) => (index % 2 === 0 ? Number(digit) : Number(digit) * 2))
    .reduce((sum, value) => sum + (value > 9 ? value - 9 : value), 0);
}

export function brandOf(number: string): string {
  return BRANDS.find(([, pattern]) => pattern.test(number))?.[0] ?? "OTHER";
}

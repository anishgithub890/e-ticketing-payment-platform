/** Quick checks for instant feedback. The Payment Service checks everything again and decides. */
export interface CardFields {
  readonly number: string;
  readonly expiry: string;
}

export interface CardProblems {
  readonly number?: string;
  readonly expiry?: string;
}

export const TEST_CARD_NUMBER = "4242 4242 4242 4242";
const MAX_DIGITS = 19;
const CENTURY = 2000;

export function formatCardNumber(input: string): string {
  const digits = input.replaceAll(/\D/g, "").slice(0, MAX_DIGITS);
  return digits.replaceAll(/(\d{4})(?=\d)/g, "$1 ");
}

export function formatExpiry(input: string): string {
  const digits = input.replaceAll(/\D/g, "").slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}

export function findCardProblems(card: CardFields, now: Date): CardProblems {
  const number = numberProblem(card.number);
  const expiry = expiryProblem(card.expiry, now);
  return { ...(number && { number }), ...(expiry && { expiry }) };
}

export function parseExpiry(expiry: string): { expiryMonth: number; expiryYear: number } | null {
  const match = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(expiry);
  return match ? { expiryMonth: Number(match[1]), expiryYear: CENTURY + Number(match[2]) } : null;
}

export function testCard(now: Date): CardFields {
  return { number: TEST_CARD_NUMBER, expiry: `12/${String((now.getFullYear() + 2) % 100).padStart(2, "0")}` };
}

function numberProblem(formatted: string): string | undefined {
  const number = formatted.replaceAll(" ", "");
  if (number === "") {
    return "Enter a card number.";
  }
  return /^\d{12,19}$/.test(number) && passesLuhn(number)
    ? undefined
    : "This is not a valid card number. Check the digits.";
}

function expiryProblem(expiry: string, now: Date): string | undefined {
  const date = parseExpiry(expiry);
  if (!date) {
    return "Enter the expiry date as MM/YY.";
  }
  // The first moment of the following month, in UTC like the server.
  return now.getTime() < Date.UTC(date.expiryYear, date.expiryMonth) ? undefined : "This card has expired.";
}

/** The checksum in every real card number. It catches most typing mistakes. */
function passesLuhn(number: string): boolean {
  const sum = Array.from(number)
    .reverse()
    .map((digit, index) => (index % 2 === 0 ? Number(digit) : Number(digit) * 2))
    .reduce((total, value) => total + (value > 9 ? value - 9 : value), 0);
  return sum % 10 === 0;
}

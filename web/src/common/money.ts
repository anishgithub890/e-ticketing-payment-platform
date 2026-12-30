/** Amounts travel as whole fils and become decimals only here, for display. */
const MINOR_PER_UNIT = 100;

export function formatMoney(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("en-AE", { style: "currency", currency, currencyDisplay: "code" }).format(
    amountMinor / MINOR_PER_UNIT,
  );
}

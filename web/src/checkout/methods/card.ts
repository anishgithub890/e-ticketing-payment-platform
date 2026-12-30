import { CardForm } from "./CardForm";
import type { PaymentMethod } from "./payment-method";

export const card: PaymentMethod = {
  method: "CARD",
  options: [{ id: "CARD", label: "Card", method: "CARD", Form: CardForm }],
  describe: ({ brand = "Card", last4 = "" }) => `${brand} ending ${last4}`,
};

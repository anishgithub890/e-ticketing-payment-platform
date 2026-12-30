import type { PaymentMethod } from "./payment-method";
import { QrisForm, UpiForm } from "./QrForm";
import { QrPanel } from "./QrPanel";

export const qr: PaymentMethod = {
  method: "QR",
  options: [
    { id: "UPI", label: "UPI QR", method: "QR", Form: UpiForm },
    { id: "QRIS", label: "QRIS QR", method: "QR", Form: QrisForm },
  ],
  describe: ({ scheme }) => (scheme ? `${scheme} QR code` : "QR code"),
  WaitingPanel: QrPanel,
};

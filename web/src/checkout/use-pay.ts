import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { hasCode, isUnanswered } from "../api/client";
import { confirmPayment, getPayment, type Payment, type PaymentChoice } from "../api/payments";
import { paymentKeyFor } from "../common/session-store";
import { paymentQueryKey } from "./use-checkout";

/** "unknown" means the payment may have gone through, so the customer must not be asked to pay again yet. */
export type PayState =
  | { readonly kind: "idle" }
  | { readonly kind: "working" }
  | { readonly kind: "failed"; readonly error: unknown }
  | { readonly kind: "unknown"; readonly isChecking: boolean };

const ALREADY_DECIDED = ["PAYMENT_ALREADY_CONFIRMED", "IDEMPOTENCY_KEY_REUSED", "PAYMENT_EXPIRED"] as const;

/**
 * Pays once. Card details pass straight through to the request and are not stored here,
 * which is why this does not use a TanStack mutation: those remember their input.
 */
export function usePay(paymentId: string, token: string) {
  const [state, setState] = useState<PayState>({ kind: "idle" });
  const queryClient = useQueryClient();

  /** The page then moves on to the receipt or the QR code. Until it has, the state stays as it is. */
  const show = async (payment: Payment) => {
    // An older answer that is still on its way must not replace this one.
    await queryClient.cancelQueries({ queryKey: paymentQueryKey(paymentId) });
    queryClient.setQueryData(paymentQueryKey(paymentId), payment);
  };

  /** Reads the real result. Only if the payment has not started may the customer try again. */
  const findOut = async (reason: unknown) => {
    try {
      const payment = await getPayment(paymentId, token);
      await show(payment);
      if (payment.status === "CREATED") {
        setState({ kind: "failed", error: reason });
      }
    } catch {
      setState({ kind: "unknown", isChecking: false });
    }
  };

  const pay = async (choice: PaymentChoice) => {
    setState({ kind: "working" });
    try {
      await show(await confirmPayment(paymentId, token, paymentKeyFor(paymentId), choice));
    } catch (error) {
      if (isUnanswered(error) || hasCode(error, ...ALREADY_DECIDED)) {
        await findOut(error);
      } else {
        setState({ kind: "failed", error });
      }
    }
  };

  const checkAgain = async () => {
    setState({ kind: "unknown", isChecking: true });
    await findOut(null);
  };

  return { state, pay, checkAgain };
}

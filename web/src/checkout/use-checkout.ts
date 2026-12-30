import { useQuery } from "@tanstack/react-query";
import { ApiFailure, hasCode } from "../api/client";
import { getPayment, type Payment } from "../api/payments";
import { getOrder, type Order, registerPayment } from "../api/tickets";
import { readCheckoutToken } from "../common/session-store";

const POLL_MS = 1000;

export const paymentQueryKey = (paymentId: string) => ["payment", paymentId] as const;

export type Checkout =
  | { readonly kind: "loading" }
  | { readonly kind: "failed"; readonly error: unknown; readonly retry: () => void }
  | { readonly kind: "ended"; readonly reason: "expired" | "session" }
  | { readonly kind: "ready"; readonly order: Order; readonly payment: Payment; readonly token: string };

/** Loads an order and its payment. Checkout and confirmation share it, so they never disagree on the state. */
export function useCheckout(orderId: string, waitUntilPaid = false): Checkout {
  const token = readCheckoutToken(orderId) ?? "";
  const order = useQuery({
    queryKey: ["order", orderId],
    queryFn: () => getOrder(orderId, token),
    enabled: token !== "",
    refetchInterval: ({ state }) => (waitUntilPaid && state.data?.status !== "PAID" ? POLL_MS : false),
  });
  const isOpen = order.data !== undefined && order.data.status !== "EXPIRED";
  const registration = useQuery({
    queryKey: ["payment-id", orderId],
    queryFn: () => registerPayment(orderId, token),
    enabled: isOpen && order.data.paymentId === null,
    staleTime: Infinity,
  });
  const paymentId = order.data?.paymentId ?? registration.data ?? "";
  const payment = useQuery({
    queryKey: paymentQueryKey(paymentId),
    queryFn: () => getPayment(paymentId, token),
    enabled: isOpen && paymentId !== "",
    refetchInterval: ({ state }) => (state.data?.status === "PROCESSING" ? POLL_MS : false),
  });

  if (token === "") {
    return { kind: "ended", reason: "session" };
  }
  if (order.data?.status === "EXPIRED" || payment.data?.status === "CANCELLED") {
    return { kind: "ended", reason: "expired" };
  }
  if (order.data && payment.data) {
    return { kind: "ready", order: order.data, payment: payment.data, token };
  }
  const failed = [order, registration, payment].find((query) => query.isError && query.data === undefined);
  return failed ? fromError(failed.error, () => void failed.refetch()) : { kind: "loading" };
}

function fromError(error: unknown, retry: () => void): Checkout {
  if (hasCode(error, "ORDER_EXPIRED")) {
    return { kind: "ended", reason: "expired" };
  }
  if (error instanceof ApiFailure && [400, 401, 404].includes(error.status)) {
    return { kind: "ended", reason: "session" };
  }
  return { kind: "failed", error, retry };
}

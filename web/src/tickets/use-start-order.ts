import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { isUnanswered } from "../api/client";
import { createOrder, type NewOrderItem } from "../api/tickets";
import { forgetOrderKey, orderKeyFor, saveCheckoutToken } from "../common/session-store";

/** Holds the tickets and moves to checkout. */
export function useStartOrder() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (items: readonly NewOrderItem[]) => {
      const selection = items.map((item) => `${item.code}x${String(item.quantity)}`).join(",");
      try {
        const order = await createOrder(items, orderKeyFor(selection));
        forgetOrderKey();
        return order;
      } catch (error) {
        // Without an answer the order may exist, so the key is kept: trying again returns that same order.
        if (!isUnanswered(error)) {
          forgetOrderKey();
        }
        throw error;
      }
    },
    onSuccess: ({ orderId, checkoutToken }) => {
      saveCheckoutToken(orderId, checkoutToken);
      void navigate(`/checkout/${orderId}`);
    },
    onError: () => queryClient.invalidateQueries({ queryKey: ["ticket-types"] }),
  });
}

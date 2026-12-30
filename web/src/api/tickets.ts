import { request } from "./client";
import type { components } from "./generated/ticket-service";

type Schemas = components["schemas"];
export type TicketType = Schemas["TicketTypeResponse"];
export type OrderItem = Schemas["OrderItemResponse"];
export type OrderTickets = Schemas["OrderTicketsResponse"];
export type NewOrderItem = Schemas["OrderItemRequest"];

export type Order = Schemas["OrderResponse"] & {
  /** Add this to the browser's clock to get the server's. The customer's clock may be wrong. */
  readonly clockOffsetMs: number;
};

export function getTicketTypes(): Promise<TicketType[]> {
  return request<TicketType[]>("/api/ticket-types");
}

export async function createOrder(
  items: readonly NewOrderItem[],
  idempotencyKey: string,
): Promise<{ orderId: string; checkoutToken: string }> {
  const { orderId, checkoutToken } = await request<Schemas["OrderResponse"]>("/api/orders", {
    method: "POST",
    idempotencyKey,
    body: { items } satisfies { items: readonly NewOrderItem[] },
  });
  if (checkoutToken === null) {
    throw new Error("The new order has no checkout token.");
  }
  return { orderId, checkoutToken };
}

export async function getOrder(orderId: string, token: string): Promise<Order> {
  const order = await request<Schemas["OrderResponse"]>(`/api/orders/${encodeURIComponent(orderId)}`, { token });
  return { ...order, clockOffsetMs: Date.parse(order.serverTime) - Date.now() };
}

/** Only for a paid order. The list can be empty for a moment. */
export function getOrderTickets(orderId: string, token: string): Promise<OrderTickets> {
  return request<OrderTickets>(`/api/orders/${encodeURIComponent(orderId)}/tickets`, { token });
}

/** Safe to repeat: an order has one payment, and this always returns the same one. */
export async function registerPayment(orderId: string, token: string): Promise<string> {
  const path = `/api/orders/${encodeURIComponent(orderId)}/payment`;
  const { paymentId } = await request<Schemas["OrderPaymentResponse"]>(path, { method: "POST", token });
  return paymentId;
}

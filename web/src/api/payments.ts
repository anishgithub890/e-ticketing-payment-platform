import { request } from "./client";
import type { paths } from "./generated/payment-service";

type Answer = paths["/api/payments/{id}"]["get"]["responses"][200]["content"]["application/json"];
type ConfirmBody = paths["/api/payments/{id}/confirm"]["post"]["requestBody"]["content"]["application/json"];
export type Payment = Answer["data"];

/** The Payment Service decides which methods exist and checks their details. */
export interface PaymentChoice {
  readonly method: string;
  readonly details: Readonly<Record<string, unknown>>;
}

export function getPayment(paymentId: string, token: string): Promise<Payment> {
  return request<Payment>(`/api/payments/${encodeURIComponent(paymentId)}`, { token });
}

export function confirmPayment(
  paymentId: string,
  token: string,
  idempotencyKey: string,
  choice: PaymentChoice,
): Promise<Payment> {
  return request<Payment>(`/api/payments/${encodeURIComponent(paymentId)}/confirm`, {
    method: "POST",
    token,
    idempotencyKey,
    body: choice satisfies ConfirmBody,
  });
}

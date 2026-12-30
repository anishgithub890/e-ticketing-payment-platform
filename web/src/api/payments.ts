import { request } from "./client";
import type { paths } from "./generated/payment-service";

type Answer = paths["/api/payments/{id}"]["get"]["responses"][200]["content"]["application/json"];
type ConfirmBody = paths["/api/payments/{id}/confirm"]["post"]["requestBody"]["content"]["application/json"];
export type Payment = Answer["data"];

export type QrScheme = "UPI" | "QRIS";
export type PaymentChoice =
  | {
      readonly method: "CARD";
      readonly details: { readonly number: string; readonly expiryMonth: number; readonly expiryYear: number };
    }
  | { readonly method: "QR"; readonly details: { readonly scheme: QrScheme } };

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

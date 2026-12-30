import { randomBytes } from "node:crypto";
import { ApiError } from "../../common/api-error.js";
import type { NextAction, Payment, SafeDetails } from "../payment.js";

export type StartResult =
  | { readonly outcome: "succeeded"; readonly paymentReference: string }
  | { readonly outcome: "pending"; readonly delayMs: number; readonly nextAction: NextAction };

/**
 * One way to pay. A handler decides how its method behaves. It never changes a status, writes a
 * transaction or sends an event: PaymentService does that the same way for every method.
 */
export interface PaymentMethodHandler {
  readonly method: string;
  /**
   * Checks the raw input and returns only what may be stored. Throws ApiError if the input is wrong.
   * "at" is when the payment is made. For a retry, that is the time of the original payment.
   */
  validate(details: Readonly<Record<string, unknown>>, at: Date): SafeDetails;
  start(payment: Payment, details: SafeDetails): StartResult;
  /** Called when the delay of a pending payment is over. */
  complete(payment: Payment): { readonly paymentReference: string };
}

export class HandlerRegistry {
  private readonly handlers: ReadonlyMap<string, PaymentMethodHandler>;

  constructor(handlers: readonly PaymentMethodHandler[]) {
    this.handlers = new Map(handlers.map((handler) => [handler.method, handler]));
  }

  get(method: string): PaymentMethodHandler {
    const handler = this.handlers.get(method);
    if (!handler) {
      throw new ApiError(422, "UNSUPPORTED_METHOD", "This payment method is not supported.");
    }
    return handler;
  }
}

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const REFERENCE_LENGTH = 16;

/** Random, and without the letters I, L, O and U, which are easy to misread. */
export function createReference(prefix: string): string {
  const characters = Array.from(randomBytes(REFERENCE_LENGTH), (byte) => ALPHABET.charAt(byte % ALPHABET.length));
  return `${prefix}-${characters.join("")}`;
}

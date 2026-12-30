import { randomBytes } from "node:crypto";
import { ApiError } from "../../common/api-error.js";
import type { NextAction, Payment, SafeDetails } from "../payment.js";

/** All that a handler may know about a payment. Tokens, keys, status and deadline are not its concern. */
export type PayableAmount = Pick<Payment, "id" | "amountMinor" | "currency">;

export type StartResult =
  | { readonly outcome: "succeeded"; readonly paymentReference: string }
  | { readonly outcome: "pending"; readonly delayMs: number; readonly nextAction: NextAction };

export interface MethodExample {
  readonly summary: string;
  readonly details: Readonly<Record<string, unknown>>;
}

/**
 * One way to pay. A handler decides how its method behaves. It never changes a status, writes a
 * transaction or sends an event: PaymentService does that the same way for every method.
 */
export interface PaymentMethodHandler {
  /** Capital letters, digits and underscores, such as BANK_TRANSFER. The Ledger accepts nothing else. */
  readonly method: string;
  /** Example inputs. The API description shows them, so it always lists exactly the registered methods. */
  readonly examples: readonly MethodExample[];
  /**
   * Checks the raw input and returns only what may be stored. Throws ApiError if the input is wrong.
   * "at" is when the payment is made. For a retry, that is the time of the original payment.
   */
  validate(details: Readonly<Record<string, unknown>>, at: Date): SafeDetails;
  start(payment: PayableAmount, details: SafeDetails): StartResult;
  /** Called when the delay is over. Needed only by a method whose start() returns "pending". */
  complete?(payment: PayableAmount, details: SafeDetails): { readonly paymentReference: string };
}

const METHOD_NAME = /^[A-Z0-9_]{1,32}$/;

/** The methods this service accepts. A mistake in the list stops the service at startup. */
export class HandlerRegistry {
  private readonly handlers: ReadonlyMap<string, PaymentMethodHandler>;

  constructor(handlers: readonly PaymentMethodHandler[]) {
    for (const { method } of handlers) {
      if (!METHOD_NAME.test(method)) {
        throw new Error(`"${method}" is not a valid payment method name. Use capital letters, digits and underscores.`);
      }
      if (handlers.filter((handler) => handler.method === method).length > 1) {
        throw new Error(`The payment method ${method} is registered more than once.`);
      }
    }
    this.handlers = new Map(handlers.map((handler) => [handler.method, handler]));
  }

  list(): readonly PaymentMethodHandler[] {
    return [...this.handlers.values()];
  }

  get(method: string): PaymentMethodHandler {
    const handler = this.handlers.get(method);
    if (!handler) {
      throw new ApiError(422, "UNSUPPORTED_METHOD", "This payment method is not supported.", [
        `Use one of: ${[...this.handlers.keys()].join(", ")}.`,
      ]);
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

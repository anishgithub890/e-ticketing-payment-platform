# Adding a payment method

A payment method has two small parts: a handler in the Payment Service and a definition in the web pages. Everything else is shared and does not change: idempotency, locking, deadlines, transactions, event delivery, tickets, the ledger, the backoffice and the database schema.

| The handler decides | The Payment Service does, for every method |
|---|---|
| Which input is valid | Checks the token, the deadline and the idempotency key |
| What may be stored and shown | Locks the payment and changes its status |
| Success at once, or after a delay | Saves the transaction and its events together |
| The payment reference | Completes pending payments, also after a restart |

A handler receives only the payment's ID, amount and currency. It has no access to the database.

## Example: a simulated wallet

This example is not part of the product. The same wallet runs as a test in [`new-payment-method.test.ts`](../services/payment-service/test/payments/new-payment-method.test.ts).

### 1. Handler

`services/payment-service/src/payments/methods/wallet-payment-handler.ts`:

```ts
import { z } from "zod";
import { ApiError } from "../../common/api-error.js";
import type { SafeDetails } from "../payment.js";
import { createReference, type PaymentMethodHandler, type StartResult } from "./payment-method-handler.js";

const walletSchema = z.strictObject({ wallet: z.enum(["Test Pay"]) });

export class WalletPaymentHandler implements PaymentMethodHandler {
  readonly method = "WALLET";
  readonly examples = [{ summary: "Wallet", details: { wallet: "Test Pay" } }];

  /** Return only what may be stored and shown. Never return secrets or full account numbers. */
  validate(details: Readonly<Record<string, unknown>>): SafeDetails {
    const parsed = walletSchema.safeParse(details);
    if (!parsed.success) {
      throw new ApiError(422, "INVALID_WALLET", "Choose a supported wallet.");
    }
    return parsed.data;
  }

  start(): StartResult {
    return { outcome: "succeeded", paymentReference: createReference("WALLET") };
  }
}
```

Add it to the list in `services/payment-service/src/main.ts`:

```ts
const handlers = new HandlerRegistry([new CardPaymentHandler(), new QrPaymentHandler(), new WalletPaymentHandler()]);
```

The service does not start if two handlers have the same name, or if a name contains anything but capital letters, digits and underscores.

**If the customer must do something first,** return `{ outcome: "pending", delayMs, nextAction }` from `start()` and add `complete(payment, details)`, which returns the payment reference. `QrPaymentHandler` is an example.

### 2. Web pages

`web/src/checkout/methods/WalletForm.tsx`:

```tsx
import type { MethodFormProps } from "./payment-method";

export function WalletForm({ amount, isWorking, onPay }: MethodFormProps) {
  return (
    <button
      type="button"
      disabled={isWorking}
      onClick={() => {
        onPay({ wallet: "Test Pay" });
      }}
    >
      {isWorking ? "Paying…" : `Pay ${amount} with Test Pay`}
    </button>
  );
}
```

`web/src/checkout/methods/wallet.ts`:

```ts
import type { PaymentMethod } from "./payment-method";
import { WalletForm } from "./WalletForm";

export const wallet: PaymentMethod = {
  method: "WALLET",
  options: [{ id: "WALLET", label: "Wallet", method: "WALLET", Form: WalletForm }],
  describe: ({ wallet = "Wallet" }) => wallet,
};
```

Add it to the list in `web/src/checkout/methods/registry.ts`:

```ts
const METHODS: readonly PaymentMethod[] = [card, qr, wallet];
```

A method can also bring its own `WaitingPanel` for pending payments, as QR does. Without one, a general panel is shown.

### 3. API description and tests

The API description takes the method and its examples from the handler. Update the published file, then the web types:

```bash
npm --prefix services/payment-service run contract:update
```

```bash
npm --prefix web run types
```

Test the handler's own rules, and one purchase in the browser. The shared behaviour is already tested.

## What real payment methods need in addition

The handlers simulate payments, so their work is instant and always succeeds. A real provider takes time, can fail, and holds the money. That needs changes to the payment lifecycle, not only a new handler:

| Need | Why |
|---|---|
| Provider calls outside the database lock | `start()` runs while the payment is locked. A slow network call there would block it. Save the attempt first, call the provider, then save the result |
| The provider's own idempotency key | After a lost answer, the same attempt can be repeated without charging twice |
| Signed webhooks and regular status checks | The provider reports the result. It replaces the fixed delay and `complete()` |
| A failed status and new attempts | Payments can be declined. Today every accepted payment succeeds |
| Refunds with their own events and reversing journals | Late or wrong payments must go back. Posted journals are never edited |
| Settlement and fees in the ledger | Moves money from the clearing account (1010) to a bank account and records the provider's fee |
| Daily comparison with the provider's report | Finds payments that only one side knows |

**Bank transfer:** the money can take days, so a 10-minute hold does not fit. The customer needs a unique transfer reference, incoming transfers must be matched to orders, and there must be rules for amounts that are too small, too large or late.

**Cryptocurrency:** the price in AED must be fixed for a short time, and a payment counts only after enough network confirmations. It also needs one receiving address per payment, safe key storage, more currencies and exchange differences in the ledger, and legal checks on the sender. The ledger accepts only AED today.

**Real cards:** card numbers should never reach this service. Use the provider's hosted fields and store only its token.

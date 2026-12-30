import { useState } from "react";
import type { Payment, PaymentChoice } from "../api/payments";
import { formatMoney } from "../common/money";
import { FailureNotice, Notice } from "../common/Notice";
import { CardForm } from "./CardForm";
import { type MethodId, PaymentMethodPicker } from "./PaymentMethodPicker";
import { TimeUp } from "./TimeUp";
import { usePay } from "./use-pay";

interface PayPanelProps {
  readonly payment: Payment;
  readonly token: string;
  readonly isTimeUp: boolean;
}

export function PayPanel({ payment, token, isTimeUp }: PayPanelProps) {
  const [method, setMethod] = useState<MethodId>("CARD");
  const { state, pay, checkAgain } = usePay(payment.paymentId, token);
  const isWorking = state.kind === "working";
  const amount = formatMoney(payment.amountMinor, payment.currency);

  if (state.kind === "unknown") {
    return (
      <div className="panel">
        <Notice title="We could not confirm your payment yet">
          <p>It may have gone through. Check before paying again.</p>
          <button type="button" disabled={state.isChecking} onClick={() => void checkAgain()}>
            {state.isChecking ? "Checking…" : "Check my payment"}
          </button>
        </Notice>
      </div>
    );
  }
  // A payment sent just before the deadline may still succeed, so its answer comes first.
  if (isTimeUp && !isWorking) {
    return <TimeUp paymentId={payment.paymentId} token={token} />;
  }
  const submit = (choice: PaymentChoice) => void pay(choice);
  return (
    <div className="panel stack">
      <PaymentMethodPicker value={method} isDisabled={isWorking} onChange={setMethod} />
      {state.kind === "failed" && <FailedPayment error={state.error} />}
      {method === "CARD" ? (
        <CardForm submitLabel={`Pay ${amount}`} isWorking={isWorking} onPay={submit} />
      ) : (
        <button
          type="button"
          disabled={isWorking}
          onClick={() => {
            submit({ method: "QR", details: { scheme: method } });
          }}
        >
          {isWorking ? "Creating the code…" : `Show ${method} code for ${amount}`}
        </button>
      )}
    </div>
  );
}

function FailedPayment({ error }: { readonly error: unknown }) {
  return error === null ? (
    <Notice title="Your payment did not go through. You have not been charged, so you can try again." />
  ) : (
    <FailureNotice error={error} />
  );
}

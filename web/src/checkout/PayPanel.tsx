import { useState } from "react";
import type { Payment } from "../api/payments";
import { formatMoney } from "../common/money";
import { FailureNotice, Notice } from "../common/Notice";
import { PAYMENT_OPTIONS } from "./methods/registry";
import { PaymentMethodPicker } from "./PaymentMethodPicker";
import { TimeUp } from "./TimeUp";
import { usePay } from "./use-pay";

interface PayPanelProps {
  readonly payment: Payment;
  readonly token: string;
  readonly isTimeUp: boolean;
}

export function PayPanel({ payment, token, isTimeUp }: PayPanelProps) {
  const [option, setOption] = useState(PAYMENT_OPTIONS[0]);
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
  const { method, Form } = option;
  return (
    <div className="panel stack">
      <PaymentMethodPicker value={option} isDisabled={isWorking} onChange={setOption} />
      {state.kind === "failed" && <FailedPayment error={state.error} />}
      <Form amount={amount} isWorking={isWorking} onPay={(details) => void pay({ method, details })} />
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

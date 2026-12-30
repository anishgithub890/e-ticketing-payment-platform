import { useEffect, useRef } from "react";
import { formatMoney } from "../../common/money";
import type { WaitingPanelProps } from "./payment-method";

/** For a pending payment whose method needs nothing special from the customer. */
export function GeneralWaitingPanel({ payment }: WaitingPanelProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The button that opened this panel is gone, so focus moves here and screen readers announce it.
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <div className="stack">
      <h2 ref={heading} tabIndex={-1}>
        Your payment of {formatMoney(payment.amountMinor, payment.currency)} is being processed
      </h2>
      <p role="status">This page shows your receipt as soon as the payment is complete.</p>
    </div>
  );
}

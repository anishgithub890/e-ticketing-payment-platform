import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef } from "react";
import type { Payment } from "../api/payments";
import { formatMoney } from "../common/money";
import { useSecondsLeft } from "../common/use-seconds-left";
import styles from "./QrPanel.module.css";

const CODE_SIZE = 224;

interface QrPanelProps {
  readonly payment: Payment;
  readonly clockOffsetMs: number;
}

/** Waits for the simulated scan. The page keeps reading the payment and moves on by itself. */
export function QrPanel({ payment, clockOffsetMs }: QrPanelProps) {
  const { nextAction } = payment;
  const heading = useRef<HTMLHeadingElement>(null);
  // The button that opened this panel is gone, so focus moves here and screen readers announce it.
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const secondsLeft = useSecondsLeft(nextAction?.completesAt ?? "", clockOffsetMs);
  const scheme = payment.display?.["scheme"] ?? "QR";
  return (
    <div className={styles.panel}>
      <h2 ref={heading} tabIndex={-1}>
        Pay {formatMoney(payment.amountMinor, payment.currency)} with {scheme}
      </h2>
      {nextAction && (
        <QRCodeSVG value={nextAction.payload} size={CODE_SIZE} marginSize={2} title={`Simulated ${scheme} code`} />
      )}
      <p role="status" className={styles.status}>
        Waiting for your payment
      </p>
      <p className={styles.time} aria-hidden="true">
        {secondsLeft > 0 ? `About ${String(secondsLeft)} s` : "Confirming…"}
      </p>
      <p className="quiet">This is a simulated code. You do not need to scan it, and no banking app can pay it.</p>
    </div>
  );
}

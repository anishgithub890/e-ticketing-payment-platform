import styles from "./QuantityStepper.module.css";

interface QuantityStepperProps {
  readonly ticketName: string;
  readonly quantity: number;
  readonly max: number;
  readonly isLocked: boolean;
  readonly onChange: (quantity: number) => void;
}

/** At a limit the buttons are only marked as disabled. A truly disabled button would lose keyboard focus. */
export function QuantityStepper({ ticketName, quantity, max, isLocked, onChange }: QuantityStepperProps) {
  const canRemove = !isLocked && quantity > 0;
  const canAdd = !isLocked && quantity < max;
  return (
    <div className={styles.stepper} role="group" aria-label={`${ticketName} quantity`}>
      <button
        type="button"
        aria-label={`Remove one ${ticketName} ticket`}
        aria-disabled={!canRemove}
        onClick={() => {
          if (canRemove) onChange(quantity - 1);
        }}
      >
        −
      </button>
      <output aria-label={`${ticketName} tickets chosen`}>{quantity}</output>
      <button
        type="button"
        aria-label={`Add one ${ticketName} ticket`}
        aria-disabled={!canAdd}
        onClick={() => {
          if (canAdd) onChange(quantity + 1);
        }}
      >
        +
      </button>
    </div>
  );
}

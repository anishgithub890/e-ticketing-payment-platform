import styles from "./PaymentMethodPicker.module.css";

const METHODS = [
  { id: "CARD", label: "Card" },
  { id: "UPI", label: "UPI QR" },
  { id: "QRIS", label: "QRIS QR" },
] as const;

export type MethodId = (typeof METHODS)[number]["id"];

interface PaymentMethodPickerProps {
  readonly value: MethodId;
  readonly isDisabled: boolean;
  readonly onChange: (method: MethodId) => void;
}

export function PaymentMethodPicker({ value, isDisabled, onChange }: PaymentMethodPickerProps) {
  return (
    <fieldset className={styles.picker} disabled={isDisabled}>
      <legend>How would you like to pay?</legend>
      {METHODS.map(({ id, label }) => (
        <label key={id}>
          <input
            type="radio"
            name="payment-method"
            value={id}
            checked={value === id}
            onChange={() => {
              onChange(id);
            }}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

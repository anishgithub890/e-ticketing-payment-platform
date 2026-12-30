import type { PaymentOption } from "./methods/payment-method";
import { PAYMENT_OPTIONS } from "./methods/registry";
import styles from "./PaymentMethodPicker.module.css";

interface PaymentMethodPickerProps {
  readonly value: PaymentOption;
  readonly isDisabled: boolean;
  readonly onChange: (option: PaymentOption) => void;
}

export function PaymentMethodPicker({ value, isDisabled, onChange }: PaymentMethodPickerProps) {
  return (
    <fieldset className={styles.picker} disabled={isDisabled}>
      <legend>How would you like to pay?</legend>
      {PAYMENT_OPTIONS.map((option) => (
        <label key={option.id}>
          <input
            type="radio"
            name="payment-method"
            value={option.id}
            checked={value.id === option.id}
            onChange={() => {
              onChange(option);
            }}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

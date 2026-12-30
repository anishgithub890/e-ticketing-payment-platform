import { type ReactNode, type SyntheticEvent, useRef, useState } from "react";
import type { PaymentChoice } from "../api/payments";
import {
  type CardFields,
  type CardProblems,
  findCardProblems,
  formatCardNumber,
  formatExpiry,
  parseExpiry,
  testCard,
} from "./card-rules";
import styles from "./CardForm.module.css";

const EMPTY: CardFields = { number: "", expiry: "" };

interface CardFormProps {
  readonly submitLabel: string;
  readonly isWorking: boolean;
  readonly onPay: (choice: PaymentChoice) => void;
}

/** The card lives only in this component's memory and is cleared as soon as it is sent. */
export function CardForm({ submitLabel, isWorking, onPay }: CardFormProps) {
  const [card, setCard] = useState(EMPTY);
  const [problems, setProblems] = useState<CardProblems>({});
  const numberInput = useRef<HTMLInputElement>(null);
  const expiryInput = useRef<HTMLInputElement>(null);

  const change = (part: Partial<CardFields>) => {
    setCard((current) => ({ ...current, ...part }));
    setProblems({});
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const found = findCardProblems(card, new Date());
    const expiry = parseExpiry(card.expiry);
    setProblems(found);
    if (found.number) {
      numberInput.current?.focus();
    } else if (found.expiry || !expiry) {
      expiryInput.current?.focus();
    } else {
      onPay({ method: "CARD", details: { number: card.number, ...expiry } });
      setCard(EMPTY);
    }
  };

  return (
    <form className="stack" onSubmit={submit} noValidate autoComplete="off">
      <div className={styles.demo}>
        <strong>Demo: do not enter a real card.</strong>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            change(testCard(new Date()));
          }}
        >
          Use the test card
        </button>
      </div>
      <Field id="card-number" label="Card number" problem={problems.number}>
        <input
          ref={numberInput}
          id="card-number"
          inputMode="numeric"
          autoComplete="off"
          value={card.number}
          aria-invalid={problems.number !== undefined}
          aria-describedby={problems.number && "card-number-problem"}
          onChange={(event) => {
            change({ number: formatCardNumber(event.target.value) });
          }}
        />
      </Field>
      <Field id="card-expiry" label="Expiry date (MM/YY)" problem={problems.expiry}>
        <input
          ref={expiryInput}
          id="card-expiry"
          className={styles.short}
          inputMode="numeric"
          autoComplete="off"
          value={card.expiry}
          aria-invalid={problems.expiry !== undefined}
          aria-describedby={problems.expiry && "card-expiry-problem"}
          onChange={(event) => {
            change({ expiry: formatExpiry(event.target.value) });
          }}
        />
      </Field>
      <button type="submit" disabled={isWorking}>
        {isWorking ? "Paying…" : submitLabel}
      </button>
    </form>
  );
}

interface FieldProps {
  readonly id: string;
  readonly label: string;
  readonly problem: string | undefined;
  readonly children: ReactNode;
}

function Field({ id, label, problem, children }: FieldProps) {
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {children}
      {problem && (
        <p id={`${id}-problem`} className={styles.problem} role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

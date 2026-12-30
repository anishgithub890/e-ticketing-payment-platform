import type { ReactNode } from "react";
import { ApiFailure } from "../api/client";
import styles from "./Notice.module.css";

interface NoticeProps {
  readonly title: string;
  readonly children?: ReactNode;
}

export function Notice({ title, children }: NoticeProps) {
  return (
    <div className={styles.notice} role="alert">
      <strong>{title}</strong>
      {children}
    </div>
  );
}

interface FailureNoticeProps {
  readonly error: unknown;
  readonly onRetry?: () => void;
}

export function FailureNotice({ error, onRetry }: FailureNoticeProps) {
  const failure = error instanceof ApiFailure ? error : null;
  return (
    <Notice title={failure?.message ?? "Something went wrong. Please try again."}>
      {failure && failure.details.length > 0 && (
        <ul>
          {failure.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
      {onRetry && (
        <button type="button" className="secondary" onClick={onRetry}>
          Try again
        </button>
      )}
    </Notice>
  );
}

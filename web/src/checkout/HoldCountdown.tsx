import { formatDuration } from "../common/use-seconds-left";
import styles from "./HoldCountdown.module.css";

const WARNING_SECONDS = 60;

export function HoldCountdown({ secondsLeft }: { readonly secondsLeft: number }) {
  const isEnding = secondsLeft <= WARNING_SECONDS;
  return (
    <div className={styles.hold}>
      <span>Tickets held for</span>
      <span role="timer" className={styles.time}>
        {formatDuration(secondsLeft)}
      </span>
      {/* Read out once. A screen reader that repeated every second would be unusable. */}
      <span role="status" className="visually-hidden">
        {isEnding && secondsLeft > 0 ? "Less than one minute left to pay." : ""}
      </span>
    </div>
  );
}

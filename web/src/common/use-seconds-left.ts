import { useEffect, useState } from "react";

const TICK_MS = 250;
const MS_PER_SECOND = 1000;

/** Whole seconds until a server time, never below zero. */
export function useSecondsLeft(until: string, clockOffsetMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return Math.max(0, Math.ceil((Date.parse(until) - now - clockOffsetMs) / MS_PER_SECOND));
}

export function formatDuration(seconds: number): string {
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}`;
}

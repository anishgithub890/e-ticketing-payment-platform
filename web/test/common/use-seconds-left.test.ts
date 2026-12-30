import { act, renderHook } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { formatDuration, useSecondsLeft } from "../../src/common/use-seconds-left";

test("counts down by the server's clock and stops at zero", () => {
  vi.useFakeTimers({ now: Date.parse("2026-01-01T00:00:00Z") });
  // This customer's clock is one hour behind the server's.
  const { result } = renderHook(() => useSecondsLeft("2026-01-01T01:00:03Z", 3_600_000));

  expect(result.current).toBe(3);
  act(() => {
    vi.advanceTimersByTime(2000);
  });
  expect(result.current).toBe(1);
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(result.current).toBe(0);
});

test("shows minutes and seconds", () => {
  expect([600, 61, 9, 0].map(formatDuration)).toEqual(["10:00", "1:01", "0:09", "0:00"]);
});

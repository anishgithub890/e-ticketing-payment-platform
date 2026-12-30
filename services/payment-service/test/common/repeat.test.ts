import { expect, test, vi } from "vitest";
import { repeat } from "../../src/common/repeat.js";

test("continues after a failure", async () => {
  const onError = vi.fn();
  const task = vi.fn().mockRejectedValueOnce(new Error("first run fails")).mockResolvedValue(undefined);

  const worker = repeat(task, 1, onError);
  await vi.waitFor(() => {
    expect(task.mock.calls.length).toBeGreaterThan(2);
  });
  await worker.stop();

  expect(onError).toHaveBeenCalledTimes(1);
});

test("stopping waits for the current run and starts no other", async () => {
  let finishRun: () => void = () => undefined;
  const task = vi.fn(() => new Promise<void>((resolve) => {
    finishRun = resolve;
  }));
  const worker = repeat(task, 1, vi.fn());
  let isStopped = false;

  const stopped = worker.stop().then(() => {
    isStopped = true;
  });
  await Promise.resolve();
  expect(isStopped).toBe(false);
  finishRun();
  await stopped;

  expect(task).toHaveBeenCalledTimes(1);
});

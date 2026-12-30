export interface RepeatingTask {
  /** Resolves when the current run has finished, and starts no further run. */
  readonly stop: () => Promise<void>;
}

/** Runs the task again and again with a pause in between. Runs never overlap, and a failure does not end the loop. */
export function repeat(task: () => Promise<unknown>, pauseMs: number, onError: (error: unknown) => void): RepeatingTask {
  const stopping = new AbortController();

  async function loop(): Promise<void> {
    while (!stopping.signal.aborted) {
      try {
        await task();
      } catch (error) {
        onError(error);
      }
      await pause(pauseMs, stopping.signal);
    }
  }

  const finished = loop();
  return {
    stop: () => {
      stopping.abort();
      return finished;
    },
  };
}

function pause(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    signal.addEventListener("abort", finish);
  });
}

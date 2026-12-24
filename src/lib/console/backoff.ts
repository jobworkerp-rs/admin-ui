const FIRST_DELAY_MS = 500;
const MAX_DELAY_MS = 15_000;

/** Waits longer after every failure in a row. */
export class Backoff {
  private delay = FIRST_DELAY_MS;
  private wake: (() => void) | undefined;

  reset() {
    this.delay = FIRST_DELAY_MS;
  }

  /** Ends the current wait. */
  skip() {
    this.reset();
    this.wake?.();
  }

  async wait(signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    const delay = this.delay;
    this.delay = Math.min(delay * 2, MAX_DELAY_MS);
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        this.wake = undefined;
        resolve();
      };
      const timer = setTimeout(finish, delay);
      signal.addEventListener('abort', finish);
      this.wake = finish;
    });
  }
}

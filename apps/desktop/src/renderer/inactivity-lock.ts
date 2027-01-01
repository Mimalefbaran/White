export interface InactivityLockOptions {
  timeoutMs: number;
  onLock: () => void | Promise<void>;
  onError?: (error: unknown) => void;
  now?: () => number;
  scheduleTimeout?: (callback: () => void, delayMs: number) => number;
  clearTimeout?: (handle: number) => void;
}

/**
 * Locks after a period without user activity.
 *
 * Visibility changes never count as activity. When the window becomes visible
 * again, the timer is recalculated from the last real input so a throttled
 * background timer cannot extend the inactivity deadline.
 */
export class InactivityLock {
  private readonly now: () => number;
  private readonly scheduleTimeout: (callback: () => void, delayMs: number) => number;
  private readonly clearTimeout: (handle: number) => void;
  private timer: number | undefined;
  private lastActivityAt = 0;
  private running = false;
  private lockPending = false;

  constructor(private readonly options: InactivityLockOptions) {
    this.now = options.now ?? Date.now;
    this.scheduleTimeout = options.scheduleTimeout ??
      ((callback, delayMs) => window.setTimeout(callback, delayMs));
    this.clearTimeout = options.clearTimeout ??
      ((handle) => window.clearTimeout(handle));
  }

  start(): void {
    if (this.running || this.options.timeoutMs <= 0) return;
    this.running = true;
    this.lastActivityAt = this.now();
    this.schedule();
  }

  /** Record actual user input and begin a fresh inactivity interval. */
  activity(): void {
    if (!this.running || this.lockPending) return;
    this.lastActivityAt = this.now();
    this.schedule();
  }

  /**
   * Recalculate after returning to the app, but do not reset the deadline.
   * A hidden window is already covered by the active timer.
   */
  visibilityChanged(isVisible: boolean): void {
    if (!isVisible || !this.running || this.lockPending) return;
    this.schedule();
  }

  stop(): void {
    this.running = false;
    this.lockPending = false;
    this.clearScheduledTimer();
  }

  private schedule(): void {
    this.clearScheduledTimer();
    if (!this.running || this.lockPending) return;

    const elapsed = Math.max(0, this.now() - this.lastActivityAt);
    const remaining = Math.max(0, this.options.timeoutMs - elapsed);
    this.timer = this.scheduleTimeout(() => {
      this.timer = undefined;
      if (!this.running || this.lockPending) return;

      const currentElapsed = Math.max(0, this.now() - this.lastActivityAt);
      if (currentElapsed < this.options.timeoutMs) {
        this.schedule();
        return;
      }

      this.lockPending = true;
      void Promise.resolve()
        .then(() => this.options.onLock())
        .catch((error: unknown) => {
          if (!this.running) return;
          this.lockPending = false;
          // If saving or locking fails, give the user another full interval
          // instead of retrying continuously against an expired deadline.
          this.lastActivityAt = this.now();
          this.options.onError?.(error);
          this.schedule();
        });
    }, remaining);
  }

  private clearScheduledTimer(): void {
    if (this.timer !== undefined) {
      this.clearTimeout(this.timer);
      this.timer = undefined;
    }
  }
}

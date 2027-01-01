import { describe, expect, it, vi } from "vitest";
import { InactivityLock } from "./inactivity-lock";

function createClock() {
  let currentTime = 0;
  let nextId = 1;
  const timers = new Map<number, { dueAt: number; callback: () => void }>();

  const runDueTimers = () => {
    while (true) {
      const due = [...timers.entries()]
        .filter(([, timer]) => timer.dueAt <= currentTime)
        .sort((a, b) => a[1].dueAt - b[1].dueAt)[0];
      if (!due) return;
      timers.delete(due[0]);
      due[1].callback();
    }
  };

  return {
    now: () => currentTime,
    scheduleTimeout: (callback: () => void, delayMs: number) => {
      const id = nextId++;
      timers.set(id, { dueAt: currentTime + Math.max(0, delayMs), callback });
      return id;
    },
    clearTimeout: (id: number) => {
      timers.delete(id);
    },
    elapse: (milliseconds: number, runTimers = true) => {
      currentTime += milliseconds;
      if (runTimers) runDueTimers();
    },
    runDueTimers,
  };
}

describe("InactivityLock", () => {
  it("does not extend the deadline when the window becomes hidden", async () => {
    const clock = createClock();
    const onLock = vi.fn();
    const inactivityLock = new InactivityLock({
      timeoutMs: 60_000,
      onLock,
      now: clock.now,
      scheduleTimeout: clock.scheduleTimeout,
      clearTimeout: clock.clearTimeout,
    });

    inactivityLock.start();
    clock.elapse(45_000, false);
    inactivityLock.visibilityChanged(false);
    clock.elapse(15_000);
    await Promise.resolve();

    expect(onLock).toHaveBeenCalledTimes(1);
    inactivityLock.stop();
  });

  it("locks immediately on resume when the background timer was throttled past its deadline", async () => {
    const clock = createClock();
    const onLock = vi.fn();
    const inactivityLock = new InactivityLock({
      timeoutMs: 60_000,
      onLock,
      now: clock.now,
      scheduleTimeout: clock.scheduleTimeout,
      clearTimeout: clock.clearTimeout,
    });

    inactivityLock.start();
    clock.elapse(75_000, false);
    inactivityLock.visibilityChanged(true);
    clock.runDueTimers();
    await Promise.resolve();

    expect(onLock).toHaveBeenCalledTimes(1);
    inactivityLock.stop();
  });

  it("starts a fresh interval after genuine user activity", async () => {
    const clock = createClock();
    const onLock = vi.fn();
    const inactivityLock = new InactivityLock({
      timeoutMs: 60_000,
      onLock,
      now: clock.now,
      scheduleTimeout: clock.scheduleTimeout,
      clearTimeout: clock.clearTimeout,
    });

    inactivityLock.start();
    clock.elapse(55_000, false);
    inactivityLock.activity();
    clock.elapse(59_999);
    await Promise.resolve();
    expect(onLock).not.toHaveBeenCalled();

    clock.elapse(1);
    await Promise.resolve();
    expect(onLock).toHaveBeenCalledTimes(1);
    inactivityLock.stop();
  });

  it("retries after a failed lock without entering a tight retry loop", async () => {
    const clock = createClock();
    const failure = new Error("save failed");
    const onLock = vi.fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(undefined);
    const onError = vi.fn();
    const inactivityLock = new InactivityLock({
      timeoutMs: 60_000,
      onLock,
      onError,
      now: clock.now,
      scheduleTimeout: clock.scheduleTimeout,
      clearTimeout: clock.clearTimeout,
    });

    inactivityLock.start();
    clock.elapse(60_000);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(onLock).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(failure);

    clock.elapse(59_999);
    expect(onLock).toHaveBeenCalledTimes(1);
    clock.elapse(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(onLock).toHaveBeenCalledTimes(2);
    inactivityLock.stop();
  });
});

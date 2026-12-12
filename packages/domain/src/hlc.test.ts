import { describe, expect, it } from "vitest";
import { compareHlc, createHlcClock, formatHlc, parseHlc } from "./hlc.js";

const DEV_A = "01900000-0000-7000-8000-00000000000a";
const DEV_B = "01900000-0000-7000-8000-00000000000b";

describe("hlc", () => {
  it("round-trips through its string form", () => {
    const h = { wallMs: 1_800_000_000_000, counter: 37, deviceId: DEV_A };
    expect(parseHlc(formatHlc(h))).toEqual(h);
  });

  it("string order equals logical order", () => {
    const hs = [
      { wallMs: 9, counter: 0, deviceId: DEV_A },
      { wallMs: 10, counter: 0, deviceId: DEV_A },
      { wallMs: 10, counter: 1, deviceId: DEV_A },
      { wallMs: 10, counter: 1, deviceId: DEV_B },
      { wallMs: 10, counter: 0xfffff, deviceId: DEV_A },
      { wallMs: 1_800_000_000_000, counter: 0, deviceId: DEV_A },
    ].map(formatHlc);
    expect([...hs].sort(compareHlc)).toEqual(hs);
  });

  it("ticks strictly upward with a frozen clock", () => {
    const c = createHlcClock(DEV_A, () => 1000);
    let prev = c.tick();
    for (let i = 0; i < 100; i++) {
      const next = c.tick();
      expect(compareHlc(next, prev)).toBe(1);
      prev = next;
    }
  });

  it("ticks strictly upward when the wall clock moves backwards", () => {
    let t = 5000;
    const c = createHlcClock(DEV_A, () => t);
    const a = c.tick();
    t = 100;
    const b = c.tick();
    expect(compareHlc(b, a)).toBe(1);
  });

  it("observing a remote timestamp from the future moves the clock past it", () => {
    const c = createHlcClock(DEV_A, () => 1000);
    const remote = formatHlc({ wallMs: 9_000, counter: 5, deviceId: DEV_B });
    const after = c.observe(remote);
    expect(compareHlc(after, remote)).toBe(1);
    expect(compareHlc(c.tick(), after)).toBe(1);
  });

  it("is seeded from the highest persisted value so restarts never go backwards", () => {
    const first = createHlcClock(DEV_A, () => 7000);
    const last = first.tick();
    const restarted = createHlcClock(DEV_A, () => 10, last);
    expect(compareHlc(restarted.tick(), last)).toBe(1);
  });

  it("rejects malformed input", () => {
    expect(() => parseHlc("nope")).toThrow();
  });
});

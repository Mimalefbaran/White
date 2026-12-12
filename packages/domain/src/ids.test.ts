import { describe, expect, it } from "vitest";
import { createUuidV7Generator, isUuidV7, uuidV7TimestampMs } from "./ids.js";

const rnd = (n: number) => {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256);
  return b;
};

describe("uuidv7", () => {
  it("produces RFC 9562 version 7 / variant 10 ids", () => {
    const gen = createUuidV7Generator({ nowMs: () => 1_800_000_000_000, randomBytes: rnd });
    for (let i = 0; i < 200; i++) expect(isUuidV7(gen())).toBe(true);
  });

  it("embeds the millisecond timestamp", () => {
    const gen = createUuidV7Generator({ nowMs: () => 1_800_000_123_456, randomBytes: rnd });
    expect(uuidV7TimestampMs(gen())).toBe(1_800_000_123_456);
  });

  it("is strictly increasing, even inside one millisecond", () => {
    const gen = createUuidV7Generator({ nowMs: () => 1_800_000_000_000, randomBytes: rnd });
    let prev = gen();
    for (let i = 0; i < 20_000; i++) {
      const next = gen();
      expect(next > prev).toBe(true);
      prev = next;
    }
  });

  it("never goes backwards when the wall clock does", () => {
    let t = 1_800_000_000_500;
    const gen = createUuidV7Generator({ nowMs: () => t, randomBytes: rnd });
    const a = gen();
    t -= 400;
    const b = gen();
    expect(b > a).toBe(true);
  });

  it("rejects non-v7 values", () => {
    expect(isUuidV7("123e4567-e89b-12d3-a456-426614174000")).toBe(false);
    expect(isUuidV7(42)).toBe(false);
  });
});

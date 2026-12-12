/**
 * UUIDv7 (RFC 9562) generation.
 *
 * Day-One Contract #1: every record has a UUIDv7 id; ids are never reused.
 * This module is pure: time and randomness are injected, so the domain
 * layer imports no Node or DOM API (architecture §3.1, "Domain" layer).
 */

export interface UuidV7Deps {
  /** Milliseconds since the Unix epoch. */
  nowMs: () => number;
  /** Fills and returns `n` cryptographically secure random bytes. */
  randomBytes: (n: number) => Uint8Array;
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));

function format(bytes: Uint8Array): string {
  const h = (i: number) => HEX[bytes[i] as number] as string;
  return (
    h(0) + h(1) + h(2) + h(3) + "-" + h(4) + h(5) + "-" + h(6) + h(7) + "-" +
    h(8) + h(9) + "-" + h(10) + h(11) + h(12) + h(13) + h(14) + h(15)
  );
}

/**
 * Creates a generator whose output is strictly increasing within one process
 * (RFC 9562 §6.2, method 1: a 12-bit counter in `rand_a`, re-seeded each new
 * millisecond). If the counter would overflow, the timestamp is advanced.
 */
export function createUuidV7Generator(deps: UuidV7Deps): () => string {
  let lastMs = -1;
  let counter = 0;

  return function uuidv7(): string {
    let ms = Math.max(deps.nowMs(), lastMs);
    if (ms === lastMs) {
      counter += 1;
      if (counter > 0xfff) {
        ms += 1;
        counter = seedCounter(deps);
      }
    } else {
      counter = seedCounter(deps);
    }
    lastMs = ms;

    const rnd = deps.randomBytes(8);
    const b = new Uint8Array(16);
    // 48-bit big-endian unix_ts_ms
    const hi = Math.floor(ms / 0x1_0000_0000);
    const lo = ms >>> 0;
    b[0] = (hi >>> 8) & 0xff;
    b[1] = hi & 0xff;
    b[2] = (lo >>> 24) & 0xff;
    b[3] = (lo >>> 16) & 0xff;
    b[4] = (lo >>> 8) & 0xff;
    b[5] = lo & 0xff;
    // version 7 + 12-bit counter (rand_a)
    b[6] = 0x70 | ((counter >>> 8) & 0x0f);
    b[7] = counter & 0xff;
    // variant 10 + 62 random bits (rand_b)
    b[8] = 0x80 | ((rnd[0] as number) & 0x3f);
    for (let i = 1; i < 8; i++) b[8 + i] = rnd[i] as number;
    return format(b);
  };
}

/** Seeds the counter below 2^11 so a full millisecond of headroom remains. */
function seedCounter(deps: UuidV7Deps): number {
  const r = deps.randomBytes(2);
  return (((r[0] as number) << 8) | (r[1] as number)) & 0x7ff;
}

const UUID_V7_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isUuidV7(value: unknown): value is string {
  return typeof value === "string" && UUID_V7_RE.test(value);
}

/** Extracts the embedded millisecond timestamp from a UUIDv7. */
export function uuidV7TimestampMs(id: string): number {
  if (!isUuidV7(id)) throw new Error(`Not a UUIDv7: ${id}`);
  return parseInt(id.slice(0, 8) + id.slice(9, 13), 16);
}

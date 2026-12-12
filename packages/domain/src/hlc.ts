/**
 * Hybrid logical clock (Kulkarni et al., 2014).
 *
 * Day-One Contract #5: every event carries (device_id, HLC). The string form
 * is fixed-width so that plain lexicographic comparison equals causal order,
 * which lets SQLite and the pure `fold` agree on "latest" without parsing.
 *
 * Format: `<wallMs: 15 digits>.<counter: 5 hex>.<deviceId>`
 */

export interface Hlc {
  wallMs: number;
  counter: number;
  deviceId: string;
}

const WALL_DIGITS = 15;
const COUNTER_DIGITS = 5;
const MAX_COUNTER = 0xfffff;

export function formatHlc(h: Hlc): string {
  return (
    String(h.wallMs).padStart(WALL_DIGITS, "0") +
    "." +
    h.counter.toString(16).padStart(COUNTER_DIGITS, "0") +
    "." +
    h.deviceId
  );
}

const HLC_RE = /^(\d{15})\.([0-9a-f]{5})\.(.+)$/;

export function parseHlc(s: string): Hlc {
  const m = HLC_RE.exec(s);
  if (!m) throw new Error(`Invalid HLC: ${s}`);
  return { wallMs: Number(m[1]), counter: parseInt(m[2] as string, 16), deviceId: m[3] as string };
}

export function isHlc(value: unknown): value is string {
  return typeof value === "string" && HLC_RE.test(value);
}

/** Total order: wall time, then counter, then device id (deterministic tie-break). */
export function compareHlc(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function maxHlc(a: string | undefined, b: string | undefined): string | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return compareHlc(a, b) >= 0 ? a : b;
}

export interface HlcClock {
  /** Timestamp for a local event. Strictly greater than every previous value. */
  tick(): string;
  /** Merges a timestamp observed on a remote event, then ticks. */
  observe(remote: string): string;
  /** Last issued or observed value, if any. */
  last(): string | undefined;
}

/**
 * @param deviceId   this replica's id
 * @param nowMs      injected wall clock (ClockPort)
 * @param seed       highest HLC already persisted (so restarts never go backwards)
 */
export function createHlcClock(deviceId: string, nowMs: () => number, seed?: string): HlcClock {
  let wallMs = 0;
  let counter = 0;
  if (seed !== undefined) {
    const s = parseHlc(seed);
    wallMs = s.wallMs;
    counter = s.counter;
  }
  let issued = seed;

  const advance = (remote?: Hlc): string => {
    const phys = nowMs();
    const prevWall = wallMs;
    wallMs = Math.max(prevWall, remote ? remote.wallMs : 0, phys);
    if (wallMs === prevWall && remote && wallMs === remote.wallMs) {
      counter = Math.max(counter, remote.counter) + 1;
    } else if (wallMs === prevWall) {
      counter += 1;
    } else if (remote && wallMs === remote.wallMs) {
      counter = remote.counter + 1;
    } else {
      counter = 0;
    }
    if (counter > MAX_COUNTER) throw new Error("HLC counter overflow");
    issued = formatHlc({ wallMs, counter, deviceId });
    return issued;
  };

  return {
    tick: () => advance(),
    observe: (remote) => advance(parseHlc(remote)),
    last: () => issued,
  };
}

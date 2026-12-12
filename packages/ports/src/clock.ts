export interface ClockPort {
  /** Milliseconds since the Unix epoch. */
  nowMs(): number;
}

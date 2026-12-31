import { SqliteStorage, createSystemIdPort } from "@kos/adapters-desktop";
import type { ClockPort } from "@kos/ports";
import { createCore, type Core } from "./create-core.js";

/** A controllable clock so HLC and UUID behaviour is deterministic in tests. */
export function fakeClock(start = 1_800_000_000_000): ClockPort & { advance(ms: number): void } {
  let t = start;
  return { nowMs: () => t, advance: (ms: number) => { t += ms; } };
}

export function openReplica(opts: { path?: string; snapshotDir?: string; clock?: ClockPort; joinWorkspaceId?: string } = {}): { core: Core; storage: SqliteStorage } {
  const storage = SqliteStorage.open({ path: opts.path ?? ":memory:", ...(opts.snapshotDir ? { snapshotDir: opts.snapshotDir } : {}) });
  const clock = opts.clock ?? fakeClock();
  const core = createCore({ storage, searchIndex: storage, clock, ids: createSystemIdPort(clock), ...(opts.joinWorkspaceId ? { joinWorkspaceId: opts.joinWorkspaceId } : {}) });
  return { core, storage };
}

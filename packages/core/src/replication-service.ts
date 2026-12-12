import { parseEvent, type RawEvent } from "@kos/domain";
import type { CommitResult, StoredEvent } from "@kos/ports";
import type { ServiceContext } from "./context.js";

/**
 * Substrate for encrypted sync (Phase 4). No sync UI or transport exists yet;
 * this service only proves, in tests, that replicas exchanging event batches
 * converge (Day-One Contract: the two-device test).
 */
export class ReplicationService {
  constructor(private readonly ctx: ServiceContext) {}

  /** Events appended locally after `afterSeq`, in append order. */
  exportEvents(afterSeq = 0, limit?: number): StoredEvent[] {
    return this.ctx.storage.readEvents(afterSeq, limit);
  }

  /**
   * Applies a batch received from another replica. Events are upcast and
   * validated, must belong to this workspace, and are applied idempotently.
   */
  applyRemote(events: readonly RawEvent[]): CommitResult {
    const parsed = events.map((raw) => {
      const e = parseEvent(raw);
      if (e.workspaceId !== this.ctx.workspaceId) {
        throw new Error("Refusing event from a different workspace");
      }
      return e;
    });
    for (const e of parsed) this.ctx.hlc.observe(e.hlc);
    return this.ctx.storage.commit(parsed);
  }
}

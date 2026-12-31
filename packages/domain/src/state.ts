import { compareHlc } from "./hlc.js";
import type { DomainEvent, ItemKind, VersionPayload } from "./events.js";

/**
 * State is a fold of events (Day-One Contract #5).
 *
 * The fold is commutative and idempotent for the events it understands, which
 * is what lets two replicas that exchange event batches converge without a
 * coordinator: versions form a grow-only set and the head is the version with
 * the greatest HLC (last-writer-wins, deterministic tie-break by device id).
 * Concurrent edits to one note body are therefore resolved to one head while
 * every version stays in history; conflict copies arrive with sync (Phase 4).
 */
export interface VersionState {
  id: string;
  itemId: string;
  workspaceId: string;
  contentHash: string;
  bodyRef: string;
  authorDeviceId: string;
  hlc: string;
  parentVersionId: string | null;
}

export interface ItemState {
  id: string;
  workspaceId: string;
  kind: ItemKind;
  createdHlc: string;
  /** HLC of the newest delete/restore decision, including when the item is live. */
  lifecycleHlc: string;
  deletedHlc: string | null;
  headVersionId: string;
  versions: Record<string, VersionState>;
}

export interface WorkspaceState {
  items: Record<string, ItemState>;
}

export function emptyState(): WorkspaceState {
  return { items: {} };
}

function addVersion(item: ItemState, e: DomainEvent, v: VersionPayload): void {
  if (item.versions[v.versionId]) return; // idempotent
  item.versions[v.versionId] = {
    id: v.versionId,
    itemId: item.id,
    workspaceId: e.workspaceId,
    contentHash: v.contentHash,
    bodyRef: v.bodyRef,
    authorDeviceId: e.deviceId,
    hlc: e.hlc,
    parentVersionId: v.parentVersionId,
  };
  const head = item.versions[item.headVersionId];
  if (!head || compareHlc(e.hlc, head.hlc) > 0) item.headVersionId = v.versionId;
}

export function applyEvent(state: WorkspaceState, e: DomainEvent): void {
  switch (e.type) {
    case "item.created": {
      const { itemId, kind, version } = e.payload;
      let item = state.items[itemId];
      if (!item) {
        item = {
          id: itemId,
          workspaceId: e.workspaceId,
          kind,
          createdHlc: e.hlc,
          lifecycleHlc: e.hlc,
          deletedHlc: null,
          headVersionId: version.versionId,
          versions: {},
        };
        state.items[itemId] = item;
      }
      addVersion(item, e, version);
      return;
    }
    case "item.version_added": {
      const item = state.items[e.payload.itemId];
      if (!item) throw new Error(`item.version_added before item.created for ${e.payload.itemId}`);
      addVersion(item, e, e.payload.version);
      return;
    }
    case "item.deleted":
    case "item.restored": {
      const item = state.items[e.payload.itemId];
      if (!item) throw new Error(`${e.type} before item.created for ${e.payload.itemId}`);
      if (item.workspaceId !== e.workspaceId) throw new Error("Cross-workspace event rejected");
      if (compareHlc(e.hlc, item.lifecycleHlc) > 0) {
        item.lifecycleHlc = e.hlc;
        item.deletedHlc = e.type === "item.deleted" ? e.hlc : null;
      }
      return;
    }
  }
}

/** Folds events (any order within causal constraints; duplicates ignored). */
export function fold(events: Iterable<DomainEvent>): WorkspaceState {
  const state = emptyState();
  const seen = new Set<string>();
  const list = [...events].sort((a, b) => compareHlc(a.hlc, b.hlc));
  for (const e of list) {
    if (seen.has(e.eventId)) continue;
    seen.add(e.eventId);
    applyEvent(state, e);
  }
  return state;
}

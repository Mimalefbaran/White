import { compareHlc } from "./hlc.js";
import type { CalendarEventData, DomainEvent, ItemKind, VersionPayload } from "./events.js";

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
  deletedHlc: string | null;
  headVersionId: string;
  versions: Record<string, VersionState>;
}

export interface CalendarEventState extends CalendarEventData {
  workspaceId: string;
  createdHlc: string;
  updatedHlc: string;
  deletedHlc: string | null;
}

export interface WorkspaceState {
  items: Record<string, ItemState>;
  calendarEvents: Record<string, CalendarEventState>;
}

export function emptyState(): WorkspaceState {
  return { items: {}, calendarEvents: {} };
}

function addVersion(item: ItemState, e: DomainEvent, v: VersionPayload): void {
  if (item.versions[v.versionId]) return;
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
    case "calendar.event_created": {
      const value = e.payload.event;
      if (state.calendarEvents[value.id]) return;
      state.calendarEvents[value.id] = {
        ...value,
        workspaceId: e.workspaceId,
        createdHlc: e.hlc,
        updatedHlc: e.hlc,
        deletedHlc: null,
      };
      return;
    }
    case "calendar.event_updated": {
      const current = state.calendarEvents[e.payload.eventId];
      if (!current) throw new Error(`calendar.event_updated before event_created for ${e.payload.eventId}`);
      if (current.deletedHlc || compareHlc(e.hlc, current.updatedHlc) <= 0) return;
      state.calendarEvents[e.payload.eventId] = {
        ...e.payload.event,
        workspaceId: current.workspaceId,
        createdHlc: current.createdHlc,
        updatedHlc: e.hlc,
        deletedHlc: null,
      };
      return;
    }
    case "calendar.event_deleted": {
      const current = state.calendarEvents[e.payload.eventId];
      if (!current) throw new Error(`calendar.event_deleted before event_created for ${e.payload.eventId}`);
      if (!current.deletedHlc) current.deletedHlc = e.hlc;
      return;
    }
  }
}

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

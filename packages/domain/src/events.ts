import { isHlc } from "./hlc.js";
import { isUuidV7 } from "./ids.js";

/**
 * Append-only source and decision log (Day-One Contracts #2, #5 and #6).
 * Calendar mutations are first-class events so the UI can rebuild its state
 * from the same local-first log used by notes and replication.
 */
export type ItemKind = "note" | "file" | "clip";
export const ITEM_KINDS: readonly ItemKind[] = ["note", "file", "clip"];

export type CalendarEventCategory = "study" | "work" | "game";

export interface CalendarEventData {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  category: CalendarEventCategory;
  description: string;
  allDay: boolean;
}

export interface EventEnvelope<T extends string, P> {
  eventId: string;
  workspaceId: string;
  deviceId: string;
  /** Hybrid logical clock, fixed-width string (see hlc.ts). */
  hlc: string;
  actor: string;
  type: T;
  schemaVersion: number;
  payload: P;
}

/** One immutable item version, as persisted in item_versions. */
export interface VersionPayload {
  versionId: string;
  /** BLAKE3 of bodyRef. */
  contentHash: string;
  /** Inline canonical JSON or a blob reference (blob:<hash>). */
  bodyRef: string;
  parentVersionId: string | null;
}

export interface ItemCreatedPayload {
  itemId: string;
  kind: ItemKind;
  version: VersionPayload;
}

export interface ItemVersionAddedPayload {
  itemId: string;
  version: VersionPayload;
}

export type ItemCreatedEvent = EventEnvelope<"item.created", ItemCreatedPayload>;
export type ItemVersionAddedEvent = EventEnvelope<"item.version_added", ItemVersionAddedPayload>;
export type CalendarEventCreated = EventEnvelope<"calendar.event_created", { event: CalendarEventData }>;
export type CalendarEventUpdated = EventEnvelope<"calendar.event_updated", { eventId: string; event: CalendarEventData }>;
export type CalendarEventDeleted = EventEnvelope<"calendar.event_deleted", { eventId: string }>;

export type DomainEvent =
  | ItemCreatedEvent
  | ItemVersionAddedEvent
  | CalendarEventCreated
  | CalendarEventUpdated
  | CalendarEventDeleted;
export type DomainEventType = DomainEvent["type"];

export const CURRENT_EVENT_SCHEMA: Readonly<Record<DomainEventType, number>> = {
  "item.created": 1,
  "item.version_added": 1,
  "calendar.event_created": 1,
  "calendar.event_updated": 1,
  "calendar.event_deleted": 1,
};

/* ------------------------------------------------------------------ */
/* Upcasters                                                           */
/* ------------------------------------------------------------------ */

export interface RawEvent {
  eventId: string;
  workspaceId: string;
  deviceId: string;
  hlc: string;
  actor: string;
  type: string;
  schemaVersion: number;
  payload: unknown;
}

export type Upcaster = (payload: unknown) => unknown;

export interface UpcasterRegistry {
  current: Readonly<Record<string, number>>;
  /** Key: `${type}@${fromVersion}`. */
  upcasters: Readonly<Record<string, Upcaster>>;
}

export const DEFAULT_UPCASTERS: UpcasterRegistry = {
  current: CURRENT_EVENT_SCHEMA,
  upcasters: {},
};

export function upcastEvent(raw: RawEvent, registry: UpcasterRegistry = DEFAULT_UPCASTERS): RawEvent {
  const target = registry.current[raw.type];
  if (target === undefined) throw new Error(`Unknown event type: ${raw.type}`);
  if (raw.schemaVersion > target) {
    throw new Error(`Event ${raw.eventId} is from a newer schema (${raw.schemaVersion} > ${target}); update the app`);
  }
  let { schemaVersion, payload } = raw;
  while (schemaVersion < target) {
    const up = registry.upcasters[`${raw.type}@${schemaVersion}`];
    if (!up) throw new Error(`No upcaster for ${raw.type}@${schemaVersion}`);
    payload = up(payload);
    schemaVersion += 1;
  }
  return { ...raw, schemaVersion, payload };
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object";

function isVersionPayload(v: unknown): v is VersionPayload {
  return (
    isObj(v) &&
    isUuidV7(v["versionId"]) &&
    isStr(v["contentHash"]) &&
    isStr(v["bodyRef"]) &&
    (v["parentVersionId"] === null || isUuidV7(v["parentVersionId"]))
  );
}

const CALENDAR_CATEGORIES: readonly CalendarEventCategory[] = ["study", "work", "game"];

function isIsoDateTime(value: unknown): value is string {
  return typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function isCalendarEventData(value: unknown): value is CalendarEventData {
  if (!isObj(value)) return false;
  const startsAt = value["startsAt"];
  const endsAt = value["endsAt"];
  return (
    isUuidV7(value["id"]) &&
    typeof value["title"] === "string" &&
    value["title"].trim().length > 0 &&
    value["title"].length <= 200 &&
    isIsoDateTime(startsAt) &&
    isIsoDateTime(endsAt) &&
    Date.parse(endsAt) > Date.parse(startsAt) &&
    CALENDAR_CATEGORIES.includes(value["category"] as CalendarEventCategory) &&
    typeof value["description"] === "string" &&
    value["description"].length <= 4000 &&
    typeof value["allDay"] === "boolean"
  );
}

export function parseEvent(raw: RawEvent, registry: UpcasterRegistry = DEFAULT_UPCASTERS): DomainEvent {
  const e = upcastEvent(raw, registry);
  if (!isUuidV7(e.eventId) || !isUuidV7(e.workspaceId) || !isUuidV7(e.deviceId) || !isHlc(e.hlc) || !isStr(e.actor)) {
    throw new Error(`Malformed event envelope: ${raw.eventId}`);
  }
  const p = e.payload;
  switch (e.type) {
    case "item.created": {
      if (!isObj(p) || !isUuidV7(p["itemId"]) || !ITEM_KINDS.includes(p["kind"] as ItemKind) || !isVersionPayload(p["version"])) {
        throw new Error(`Malformed item.created payload: ${raw.eventId}`);
      }
      return e as ItemCreatedEvent;
    }
    case "item.version_added": {
      if (!isObj(p) || !isUuidV7(p["itemId"]) || !isVersionPayload(p["version"])) {
        throw new Error(`Malformed item.version_added payload: ${raw.eventId}`);
      }
      return e as ItemVersionAddedEvent;
    }
    case "calendar.event_created": {
      if (!isObj(p) || !isCalendarEventData(p["event"])) {
        throw new Error(`Malformed calendar.event_created payload: ${raw.eventId}`);
      }
      return e as CalendarEventCreated;
    }
    case "calendar.event_updated": {
      const event = isObj(p) ? p["event"] : undefined;
      if (!isObj(p) || !isUuidV7(p["eventId"]) || !isCalendarEventData(event) || p["eventId"] !== event.id) {
        throw new Error(`Malformed calendar.event_updated payload: ${raw.eventId}`);
      }
      return e as CalendarEventUpdated;
    }
    case "calendar.event_deleted": {
      if (!isObj(p) || !isUuidV7(p["eventId"])) {
        throw new Error(`Malformed calendar.event_deleted payload: ${raw.eventId}`);
      }
      return e as CalendarEventDeleted;
    }
    default:
      throw new Error(`Unknown event type: ${e.type}`);
  }
}

import { canonicalJson } from "./canonical.js";
import { isHlc, parseHlc } from "./hlc.js";
import { isUuidV7 } from "./ids.js";

/**
 * The append-only event log (Day-One Contract #5 and #6).
 *
 * Only source (S) and decision (D) mutations are events. In this first slice
 * the only S mutations are "a note item was created" and "a note got a new
 * immutable version". Derived data (X) and indexes (I) are not events.
 */
export type ItemKind = "note" | "file" | "clip";
export const ITEM_KINDS: readonly ItemKind[] = ["note", "file", "clip"];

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

/** One immutable item version, as persisted in `item_versions`. */
export interface VersionPayload {
  versionId: string;
  /** BLAKE3 of `bodyRef`. */
  contentHash: string;
  /** Inline canonical JSON (starts with "{") or a blob reference ("blob:<hash>"). */
  bodyRef: string;
  parentVersionId: string | null;
}

export interface ItemCreatedPayload {
  itemId: string;
  kind: ItemKind;
  /** Items are born with their first version (items.head_version_id is NOT NULL). */
  version: VersionPayload;
}

export interface ItemVersionAddedPayload {
  itemId: string;
  version: VersionPayload;
}

export interface ItemVersionRecoveredPayload {
  itemId: string;
  /** The immutable identity of the quarantined source event. */
  sourceRejectedEventId: string;
  /** The version identity carried by that rejected source event. */
  sourceVersionId: string;
  /** When present, this version explicitly resolves a previously recovered branch. */
  resolvesRecoveryEventId?: string;
  /** Optional immutable operator rationale for an explicit branch reconciliation. */
  resolutionNote?: string;
  /** A new version identity, linked to a valid parent chosen during recovery. */
  version: VersionPayload;
}

export type ItemCreatedEvent = EventEnvelope<"item.created", ItemCreatedPayload>;
export type ItemVersionAddedEvent = EventEnvelope<"item.version_added", ItemVersionAddedPayload>;
export type ItemVersionRecoveredEvent = EventEnvelope<"item.version_recovered", ItemVersionRecoveredPayload>;
export interface ItemDeletedPayload { itemId: string; }
export type ItemDeletedEvent = EventEnvelope<"item.deleted", ItemDeletedPayload>;
export interface ItemRestoredPayload { itemId: string; }
export type ItemRestoredEvent = EventEnvelope<"item.restored", ItemRestoredPayload>;
export type DomainEvent = ItemCreatedEvent | ItemVersionAddedEvent | ItemVersionRecoveredEvent | ItemDeletedEvent | ItemRestoredEvent;
export type DomainEventType = DomainEvent["type"];

/**
 * Canonical identity comparison for the event envelope and payload.
 * Adapter-local metadata (for example SQLite's append sequence) is excluded.
 */
export function canonicalEventJson(event: DomainEvent): string {
  return canonicalJson({
    eventId: event.eventId,
    workspaceId: event.workspaceId,
    deviceId: event.deviceId,
    hlc: event.hlc,
    actor: event.actor,
    type: event.type,
    schemaVersion: event.schemaVersion,
    payload: event.payload,
  });
}

/** Current payload schema version of each event type. */
export const CURRENT_EVENT_SCHEMA: Readonly<Record<DomainEventType, number>> = {
  "item.created": 1,
  "item.version_added": 1,
  "item.version_recovered": 1,
  "item.deleted": 1,
  "item.restored": 1,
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

/** Transforms the payload of schema version N into version N+1. */
export type Upcaster = (payload: unknown) => unknown;

export interface UpcasterRegistry {
  current: Readonly<Record<string, number>>;
  /** Key: `${type}@${fromVersion}`. */
  upcasters: Readonly<Record<string, Upcaster>>;
}

/** Production registry. Empty because every type is still at its first schema version. */
export const DEFAULT_UPCASTERS: UpcasterRegistry = {
  current: CURRENT_EVENT_SCHEMA,
  upcasters: {},
};

export function upcastEvent(raw: RawEvent, registry: UpcasterRegistry = DEFAULT_UPCASTERS): RawEvent {
  if (!Number.isSafeInteger(raw.schemaVersion) || raw.schemaVersion < 1) {
    throw new Error(`Invalid event schema version: ${String(raw.schemaVersion)}`);
  }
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

/**
 * Upcasts a raw event to the current schema and validates it.
 * Throws on anything malformed; callers decide whether that is fatal.
 */
export function parseEvent(raw: RawEvent, registry: UpcasterRegistry = DEFAULT_UPCASTERS): DomainEvent {
  const e = upcastEvent(raw, registry);
  if (!isUuidV7(e.eventId) || !isUuidV7(e.workspaceId) || !isUuidV7(e.deviceId) || !isHlc(e.hlc) || !isStr(e.actor)) {
    throw new Error(`Malformed event envelope: ${raw.eventId}`);
  }
  // The device suffix participates in the HLC total order. It must identify
  // the same replica as the immutable event envelope, or a malformed event
  // could claim one author while sorting as another device.
  if (parseHlc(e.hlc).deviceId !== e.deviceId) {
    throw new Error(`Mismatched HLC device id in event envelope: ${raw.eventId}`);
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
    case "item.version_recovered": {
      if (
        !isObj(p) ||
        !isUuidV7(p["itemId"]) ||
        !isUuidV7(p["sourceRejectedEventId"]) ||
        !isUuidV7(p["sourceVersionId"]) ||
        (p["resolvesRecoveryEventId"] !== undefined && !isUuidV7(p["resolvesRecoveryEventId"])) ||
        (p["resolutionNote"] !== undefined && (p["resolvesRecoveryEventId"] === undefined || typeof p["resolutionNote"] !== "string" || p["resolutionNote"].trim().length === 0 || p["resolutionNote"].length > 512)) ||
        !isVersionPayload(p["version"]) ||
        p["version"].parentVersionId === null
      ) {
        throw new Error(`Malformed item.version_recovered payload: ${raw.eventId}`);
      }
      return e as ItemVersionRecoveredEvent;
    }
    case "item.deleted": {
      if (!isObj(p) || !isUuidV7(p["itemId"])) {
        throw new Error(`Malformed item.deleted payload: ${raw.eventId}`);
      }
      return e as ItemDeletedEvent;
    }
    case "item.restored": {
      if (!isObj(p) || !isUuidV7(p["itemId"])) {
        throw new Error(`Malformed item.restored payload: ${raw.eventId}`);
      }
      return e as ItemRestoredEvent;
    }
    default:
      throw new Error(`Unknown event type: ${e.type}`);
  }
}

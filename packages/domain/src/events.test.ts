import { describe, expect, it } from "vitest";
import { CURRENT_EVENT_SCHEMA, DEFAULT_UPCASTERS, parseEvent, upcastEvent, type RawEvent } from "./events.js";
import { formatHlc } from "./hlc.js";

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const hlc = formatHlc({ wallMs: 1_800_000_000_000, counter: 0, deviceId: id(3) });

const created = (over: Partial<RawEvent> = {}): RawEvent => ({
  eventId: id(1), workspaceId: id(2), deviceId: id(3), hlc, actor: "user",
  type: "item.created", schemaVersion: 1,
  payload: { itemId: id(4), kind: "note", version: { versionId: id(5), contentHash: "h", bodyRef: "{}", parentVersionId: null } },
  ...over,
});
const deleted = (over: Partial<RawEvent> = {}): RawEvent => ({
  eventId: id(6), workspaceId: id(2), deviceId: id(3), hlc, actor: "user",
  type: "item.deleted", schemaVersion: 1, payload: { itemId: id(4) }, ...over,
});
const restored = (over: Partial<RawEvent> = {}): RawEvent => ({
  eventId: id(7), workspaceId: id(2), deviceId: id(3), hlc, actor: "user",
  type: "item.restored", schemaVersion: 1, payload: { itemId: id(4) }, ...over,
});
const recovered = (over: Partial<RawEvent> = {}): RawEvent => ({
  eventId: id(8), workspaceId: id(2), deviceId: id(3), hlc, actor: "user",
  type: "item.version_recovered", schemaVersion: 1,
  payload: {
    itemId: id(4), sourceRejectedEventId: id(9), sourceVersionId: id(10),
    version: { versionId: id(11), contentHash: "h-recovered", bodyRef: "{}", parentVersionId: id(5) },
  },
  ...over,
});

describe("event parsing", () => {
  it("accepts a well-formed current event", () => {
    expect(parseEvent(created()).type).toBe("item.created");
  });

  it("parses well-formed lifecycle events", () => {
    expect(parseEvent(deleted()).type).toBe("item.deleted");
    expect(parseEvent(restored()).type).toBe("item.restored");
    expect(parseEvent(recovered()).type).toBe("item.version_recovered");
    expect(parseEvent(recovered({
      payload: {
        itemId: id(4),
        sourceRejectedEventId: id(9),
        sourceVersionId: id(10),
        resolvesRecoveryEventId: id(12),
        resolutionNote: "Selected after reviewing the content hash",
        version: { versionId: id(11), contentHash: "h-recovered", bodyRef: "{}", parentVersionId: id(5) },
      },
    })).type).toBe("item.version_recovered");
    expect(() => parseEvent(recovered({
      payload: {
        itemId: id(4), sourceRejectedEventId: id(9), sourceVersionId: id(10), resolvesRecoveryEventId: "bad",
        version: { versionId: id(11), contentHash: "h", bodyRef: "{}", parentVersionId: id(5) },
      },
    }))).toThrow(/Malformed item.version_recovered payload/);
    expect(() => parseEvent(recovered({
      payload: {
        itemId: id(4), sourceRejectedEventId: id(9), sourceVersionId: id(10), resolvesRecoveryEventId: id(12), resolutionNote: " ".repeat(2),
        version: { versionId: id(11), contentHash: "h", bodyRef: "{}", parentVersionId: id(5) },
      },
    }))).toThrow(/Malformed item.version_recovered payload/);
    expect(() => parseEvent(recovered({
      payload: {
        itemId: id(4), sourceRejectedEventId: id(9), sourceVersionId: id(10), resolvesRecoveryEventId: id(12), resolutionNote: "x".repeat(513),
        version: { versionId: id(11), contentHash: "h", bodyRef: "{}", parentVersionId: id(5) },
      },
    }))).toThrow(/Malformed item.version_recovered payload/);
    expect(() => parseEvent(recovered({
      payload: {
        itemId: id(4), sourceRejectedEventId: id(9), sourceVersionId: id(10),
        resolutionNote: "A note without a reconciliation target",
        version: { versionId: id(11), contentHash: "h", bodyRef: "{}", parentVersionId: id(5) },
      },
    }))).toThrow(/Malformed item.version_recovered payload/);
  });

  it("rejects malformed envelopes and payloads", () => {
    expect(() => parseEvent(created({ eventId: "x" }))).toThrow(/envelope/);
    expect(() => parseEvent(created({ hlc: "x" }))).toThrow(/envelope/);
    expect(() => parseEvent(created({
      hlc: formatHlc({ wallMs: 1_800_000_000_000, counter: 0, deviceId: id(12) }),
    }))).toThrow(/Mismatched HLC device id/);
    expect(() => parseEvent(created({ payload: {} }))).toThrow(/payload/);
    expect(() => parseEvent(deleted({ payload: {} }))).toThrow(/Malformed item.deleted payload/);
    expect(() => parseEvent(restored({ payload: {} }))).toThrow(/Malformed item.restored payload/);
    expect(() => parseEvent(recovered({ payload: { itemId: id(4) } }))).toThrow(/Malformed item.version_recovered payload/);
    expect(() => parseEvent(created({ type: "item.exploded" }))).toThrow(/Unknown event type/);
  });

  it("rejects invalid schema versions before attempting to upcast", () => {
    expect(() => parseEvent(created({ schemaVersion: 0 }))).toThrow(/Invalid event schema version/);
    expect(() => parseEvent(created({ schemaVersion: 1.5 }))).toThrow(/Invalid event schema version/);
    expect(() => parseEvent(created({ schemaVersion: "1" as unknown as number }))).toThrow(/Invalid event schema version/);
  });

  it("refuses events from a newer schema instead of misreading them", () => {
    expect(() => parseEvent(created({ schemaVersion: 2 }))).toThrow(/newer schema/);
  });
});

describe("upcasters (Day-One Contract #6)", () => {
  // A synthetic future where item.created moved from schema 1 to 3.
  const registry = {
    current: { ...CURRENT_EVENT_SCHEMA, "item.created": 3 },
    upcasters: {
      "item.created@1": (p: unknown) => ({ ...(p as object), addedInV2: true }),
      "item.created@2": (p: unknown) => ({ ...(p as object), addedInV3: true }),
    },
  };

  it("applies upcasters in order up to the current version", () => {
    const up = upcastEvent(created(), registry);
    expect(up.schemaVersion).toBe(3);
    expect(up.payload).toMatchObject({ addedInV2: true, addedInV3: true });
  });

  it("fails loudly when a step is missing", () => {
    const broken = { current: registry.current, upcasters: { "item.created@2": registry.upcasters["item.created@2"] } };
    expect(() => upcastEvent(created(), broken)).toThrow(/No upcaster/);
  });

  it("is a no-op for events already at the current version", () => {
    expect(upcastEvent(created(), DEFAULT_UPCASTERS)).toEqual(created());
  });
});

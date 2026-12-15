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

const legacyCalendarEvent = {
  id: id(6),
  title: "Planning session",
  startsAt: "2026-03-05T10:00:00.000Z",
  endsAt: "2026-03-05T11:00:00.000Z",
  category: "work",
  description: "",
  allDay: false,
};

describe("event parsing", () => {
  it("accepts a well-formed current event", () => {
    expect(parseEvent(created()).type).toBe("item.created");
  });

  it("rejects malformed envelopes and payloads", () => {
    expect(() => parseEvent(created({ eventId: "x" }))).toThrow(/envelope/);
    expect(() => parseEvent(created({ hlc: "x" }))).toThrow(/envelope/);
    expect(() => parseEvent(created({ payload: {} }))).toThrow(/payload/);
    expect(() => parseEvent(created({ type: "item.exploded" }))).toThrow(/Unknown event type/);
  });

  it("upcasts v1 calendar events with defaults for newly-added metadata", () => {
    const parsed = parseEvent(created({
      type: "calendar.event_created",
      schemaVersion: 1,
      payload: { event: legacyCalendarEvent },
    }));
    expect(parsed).toMatchObject({
      schemaVersion: 4,
      payload: { event: {
        kind: "event", repeat: "none", alert: "none", tags: [], flagged: false,
        priority: "none", location: "", reminderAt: null,
      } },
    });
  });

  it("upcasts v2 calendar data with the default Event kind", () => {
    const parsed = parseEvent(created({
      type: "calendar.event_created", schemaVersion: 2,
      payload: { event: { ...legacyCalendarEvent, repeat: "none", alert: "none", tags: [], flagged: false, priority: "none", location: "", reminderAt: null } },
    }));
    expect(parsed).toMatchObject({ schemaVersion: 4, payload: { event: { kind: "event", borderStyle: "solid" } } });
  });

  it("upcasts v3 calendar events with a solid border by default", () => {
    const parsed = parseEvent(created({
      type: "calendar.event_created", schemaVersion: 3,
      payload: { event: { ...legacyCalendarEvent, kind: "event", repeat: "none", alert: "none", tags: [], flagged: false, priority: "none", location: "", reminderAt: null } },
    }));
    expect(parsed).toMatchObject({ schemaVersion: 4, payload: { event: { borderStyle: "solid" } } });
  });

  it("rejects malformed v2 calendar metadata", () => {
    expect(() => parseEvent(created({
      type: "calendar.event_created",
      schemaVersion: 2,
      payload: { event: {
        ...legacyCalendarEvent, repeat: "none", alert: "none", tags: [],
        flagged: false, priority: "urgent", location: "", reminderAt: null,
      } },
    }))).toThrow(/payload/);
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

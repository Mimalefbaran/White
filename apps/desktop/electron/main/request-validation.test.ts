import { describe, expect, it } from "vitest";
import {
  parseCreateCalendarEventRequest,
  parseDeleteCalendarEventRequest,
  parseSaveRequest,
  parseUpdateCalendarEventRequest,
} from "./request-validation";

const ID = "01900000-0000-7000-8000-000000000001";
const doc = { type: "doc", content: [{ type: "paragraph" }] };
const calendarEvent = {
  title: "Design review",
  startsAt: "2026-03-05T10:00:00.000Z",
  endsAt: "2026-03-05T11:00:00.000Z",
  category: "work",
  description: "",
  allDay: false,
};

describe("IPC payload validation", () => {
  it("accepts a well-formed note save request", () => {
    expect(parseSaveRequest({ id: ID, title: "T", doc })).toEqual({ id: ID, title: "T", doc });
  });

  it("normalizes omitted calendar metadata from older renderer requests", () => {
    expect(parseCreateCalendarEventRequest(calendarEvent)).toMatchObject({
      kind: "event", repeat: "none", alert: "none", tags: [], flagged: false,
      priority: "none", location: "", reminderAt: null,
    });
  });

  it("accepts well-formed calendar requests", () => {
    const normalized = {
      ...calendarEvent,
      kind: "event",
      repeat: "none",
      alert: "none",
      tags: [],
      flagged: false,
      priority: "none",
      location: "",
      reminderAt: null,
    };
    expect(parseCreateCalendarEventRequest(calendarEvent)).toEqual(normalized);
    expect(parseCreateCalendarEventRequest({ ...calendarEvent, kind: "frame" })).toMatchObject({ kind: "frame" });
    expect(parseUpdateCalendarEventRequest({ id: ID, event: calendarEvent })).toEqual({ id: ID, event: normalized });
    expect(parseDeleteCalendarEventRequest(ID)).toBe(ID);
  });

  it("rejects malformed or untrusted payloads", () => {
    expect(() => parseSaveRequest(null)).toThrow();
    expect(() => parseSaveRequest("x")).toThrow();
    expect(() => parseSaveRequest({ id: "nope", title: "T", doc })).toThrow(/id/);
    expect(() => parseSaveRequest({ id: ID, title: 1, doc })).toThrow(/title/);
    expect(() => parseSaveRequest({ id: ID, title: "T", doc: { type: "paragraph" } })).toThrow(/document/);
    expect(() => parseCreateCalendarEventRequest({ ...calendarEvent, title: "" })).toThrow(/title/);
    expect(() => parseCreateCalendarEventRequest({ ...calendarEvent, category: "unknown" })).toThrow(/category/);
    expect(() => parseCreateCalendarEventRequest({ ...calendarEvent, kind: "unknown" })).toThrow(/kind/);
    expect(() => parseCreateCalendarEventRequest({ ...calendarEvent, description: "x".repeat(4001) })).toThrow(/description/);
    expect(() => parseCreateCalendarEventRequest({ ...calendarEvent, repeat: "hourly" })).toThrow(/repeat/);
    expect(() => parseCreateCalendarEventRequest({ ...calendarEvent, tags: ["x".repeat(41)] })).toThrow(/tags/);
    expect(() => parseCreateCalendarEventRequest({ ...calendarEvent, reminderAt: "not-a-date" })).toThrow(/reminder/);
    expect(() => parseUpdateCalendarEventRequest({ id: "nope", event: calendarEvent })).toThrow(/id/);
    expect(() => parseDeleteCalendarEventRequest("bad-id")).toThrow(/id/);
  });
});

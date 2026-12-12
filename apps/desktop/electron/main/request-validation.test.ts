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

  it("accepts well-formed calendar requests", () => {
    expect(parseCreateCalendarEventRequest(calendarEvent)).toEqual(calendarEvent);
    expect(parseUpdateCalendarEventRequest({ id: ID, event: calendarEvent })).toEqual({ id: ID, event: calendarEvent });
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
    expect(() => parseCreateCalendarEventRequest({ ...calendarEvent, description: "x".repeat(4001) })).toThrow(/description/);
    expect(() => parseUpdateCalendarEventRequest({ id: "nope", event: calendarEvent })).toThrow(/id/);
    expect(() => parseDeleteCalendarEventRequest("bad-id")).toThrow(/id/);
  });
});

import { describe, expect, it } from "vitest";
import { parseCalendarItems } from "./calendar-validation.js";
import type { CalendarItem } from "../../src/shared/ipc";

const validItem: CalendarItem = {
  id: "calendar-item-1",
  date: "2026-12-31",
  endDate: "2027-01-02",
  time: "09:30",
  title: "Planning",
  category: "work",
  allDay: false,
  kind: "event",
  completed: false,
  reminderAt: null,
};

describe("calendar payload validation", () => {
  it("accepts valid events and returns a normalized copy", () => {
    expect(parseCalendarItems([validItem])).toEqual([validItem]);
  });

  it("rejects duplicate identifiers", () => {
    expect(() => parseCalendarItems([validItem, validItem])).toThrow(/invalid item/);
  });

  it("rejects invalid dates, categories and unbounded payloads", () => {
    expect(() => parseCalendarItems([{ ...validItem, date: "2026-02-30" }])).toThrow(/invalid item/);
    expect(() => parseCalendarItems([{ ...validItem, category: "unknown" }])).toThrow(/invalid item/);
    expect(() => parseCalendarItems(new Array(10_001).fill(validItem))).toThrow(/item limit/);
  });

  it("requires a task to remain on one date", () => {
    expect(() => parseCalendarItems([{ ...validItem, kind: "task" }])).toThrow(/invalid item/);
  });
});

import type { CalendarItem } from "../../src/shared/ipc";

const MAX_CALENDAR_ITEMS = 10_000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function isDateKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9999 || month < 1 || month > 12) return false;
  const lastDay = new Date(0);
  lastDay.setUTCFullYear(year, month, 0);
  return day >= 1 && day <= lastDay.getUTCDate();
}

/** Reject malformed or oversized calendar payloads before writing to the workspace DB. */
export function parseCalendarItems(value: unknown): CalendarItem[] {
  if (!Array.isArray(value) || value.length > MAX_CALENDAR_ITEMS) {
    throw new Error("The calendar data is invalid or exceeds the supported item limit.");
  }

  const ids = new Set<string>();
  const result: CalendarItem[] = [];
  for (const candidate of value) {
    if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) {
      throw new Error("The calendar contains an invalid item.");
    }
    const item = candidate as Record<string, unknown>;
    const { id, date, endDate, time, title, category, allDay, kind, completed, reminderAt } = item;
    if (
      typeof id !== "string" || id.length < 1 || id.length > 128 || ids.has(id) ||
      !isDateKey(date) || !isDateKey(endDate) || endDate < date ||
      typeof time !== "string" || (time !== "" && !TIME_PATTERN.test(time)) ||
      typeof title !== "string" || title.trim().length < 1 || title.length > 120 ||
      (category !== "study" && category !== "work" && category !== "game") ||
      typeof allDay !== "boolean" ||
      (kind !== "task" && kind !== "event") ||
      typeof completed !== "boolean" ||
      (reminderAt !== null && (
        typeof reminderAt !== "string" || !Number.isFinite(Date.parse(reminderAt))
      )) ||
      (kind === "task" && endDate !== date)
    ) {
      throw new Error("The calendar contains an invalid item.");
    }

    ids.add(id);
    result.push({
      id,
      date,
      endDate,
      time,
      title,
      category,
      allDay,
      kind,
      completed,
      reminderAt: reminderAt === null ? null : new Date(reminderAt as string).toISOString(),
    });
  }
  return result;
}

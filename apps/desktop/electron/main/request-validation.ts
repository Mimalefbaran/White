import {
  isPMNode,
  isUuidV7,
  type CalendarAlert,
  type CalendarItemKind,
  type CalendarPriority,
  type CalendarRepeat,
} from "@kos/domain";
import type { CalendarEventInputDto, SaveNoteRequest, UpdateCalendarEventRequest } from "../../src/shared/ipc";

/** Validates an IPC payload from the renderer. The renderer is not trusted. */
export function parseSaveRequest(raw: unknown): SaveNoteRequest {
  if (raw === null || typeof raw !== "object") throw new Error("Invalid request");
  const r = raw as Record<string, unknown>;
  if (!isUuidV7(r["id"])) throw new Error("Invalid note id");
  if (typeof r["title"] !== "string") throw new Error("Invalid title");
  if (!isPMNode(r["doc"]) || r["doc"].type !== "doc") throw new Error("Invalid document");
  return { id: r["id"], title: r["title"], doc: r["doc"] };
}

function parseCalendarInput(raw: unknown): CalendarEventInputDto {
  if (raw === null || typeof raw !== "object") throw new Error("Invalid calendar event");
  const value = raw as Record<string, unknown>;
  const categories = ["study", "work", "game"];
  const kinds: readonly CalendarItemKind[] = ["event", "frame"];
  const repeats: readonly CalendarRepeat[] = ["none", "daily", "weekly", "monthly", "yearly"];
  const alerts: readonly CalendarAlert[] = ["none", "at-time", "5m", "15m", "30m", "1h", "1d"];
  const priorities: readonly CalendarPriority[] = ["none", "low", "medium", "high"];
  if (typeof value["title"] !== "string" || !value["title"].trim() || value["title"].length > 200) {
    throw new Error("Invalid calendar event title");
  }
  if (typeof value["startsAt"] !== "string" || typeof value["endsAt"] !== "string") {
    throw new Error("Invalid calendar event dates");
  }
  if (typeof value["description"] !== "string" || value["description"].length > 4000) {
    throw new Error("Invalid calendar event description");
  }
  if (!categories.includes(value["category"] as string)) throw new Error("Invalid calendar event category");
  const kind = value["kind"] ?? "event";
  if (!kinds.includes(kind as CalendarItemKind)) throw new Error("Invalid calendar item kind");
  if (typeof value["allDay"] !== "boolean") throw new Error("Invalid all-day value");

  const repeat = value["repeat"] ?? "none";
  if (!repeats.includes(repeat as CalendarRepeat)) throw new Error("Invalid calendar repeat value");
  const alert = value["alert"] ?? "none";
  if (!alerts.includes(alert as CalendarAlert)) throw new Error("Invalid calendar alert value");
  const priority = value["priority"] ?? "none";
  if (!priorities.includes(priority as CalendarPriority)) throw new Error("Invalid calendar priority value");

  const rawTags = value["tags"] ?? [];
  if (!Array.isArray(rawTags) || rawTags.length > 20 ||
    rawTags.some((tag) => typeof tag !== "string" || !tag.trim() || tag.trim().length > 40)) {
    throw new Error("Invalid calendar tags");
  }
  const flagged = value["flagged"] ?? false;
  if (typeof flagged !== "boolean") throw new Error("Invalid calendar flag value");

  const location = value["location"] ?? "";
  if (typeof location !== "string" || location.length > 300) throw new Error("Invalid calendar location");

  const reminderAt = value["reminderAt"] ?? null;
  if (reminderAt !== null && (typeof reminderAt !== "string" ||
    !/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?(Z|[+-][0-9]{2}:[0-9]{2})$/.test(reminderAt) ||
    !Number.isFinite(Date.parse(reminderAt)))) {
    throw new Error("Invalid calendar reminder date");
  }

  return {
    kind: kind as CalendarItemKind,
    title: value["title"],
    startsAt: value["startsAt"],
    endsAt: value["endsAt"],
    category: value["category"] as CalendarEventInputDto["category"],
    description: value["description"],
    allDay: value["allDay"],
    repeat: repeat as CalendarRepeat,
    alert: alert as CalendarAlert,
    tags: [...new Set((rawTags as string[]).map((tag) => tag.trim()))],
    flagged,
    priority: priority as CalendarPriority,
    location: location.trim(),
    reminderAt: reminderAt === null ? null : reminderAt,
  };
}

export function parseCreateCalendarEventRequest(raw: unknown): CalendarEventInputDto {
  return parseCalendarInput(raw);
}

export function parseUpdateCalendarEventRequest(raw: unknown): UpdateCalendarEventRequest {
  if (raw === null || typeof raw !== "object") throw new Error("Invalid request");
  const value = raw as Record<string, unknown>;
  if (!isUuidV7(value["id"])) throw new Error("Invalid calendar event id");
  return { id: value["id"], event: parseCalendarInput(value["event"]) };
}

export function parseDeleteCalendarEventRequest(raw: unknown): string {
  if (!isUuidV7(raw)) throw new Error("Invalid calendar event id");
  return raw;
}

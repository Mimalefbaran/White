import { isPMNode, isUuidV7 } from "@kos/domain";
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
  if (typeof value["allDay"] !== "boolean") throw new Error("Invalid all-day value");
  return {
    title: value["title"],
    startsAt: value["startsAt"],
    endsAt: value["endsAt"],
    category: value["category"] as CalendarEventInputDto["category"],
    description: value["description"],
    allDay: value["allDay"],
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

import {
  canonicalJson,
  fold,
  type CalendarAlert,
  type CalendarBorderStyle,
  type CalendarEventCategory,
  type CalendarItemKind,
  type CalendarPriority,
  type CalendarRepeat,
  type DomainEvent,
} from "@kos/domain";
import type { ServiceContext } from "./context.js";

export interface CalendarEventInput {
  kind?: CalendarItemKind;
  borderStyle?: CalendarBorderStyle;
  title: string;
  startsAt: string;
  endsAt: string;
  category: CalendarEventCategory;
  description?: string;
  allDay?: boolean;
  repeat?: CalendarRepeat;
  alert?: CalendarAlert;
  tags?: string[];
  flagged?: boolean;
  priority?: CalendarPriority;
  location?: string;
  reminderAt?: string | null;
}

export interface CalendarEventView {
  id: string;
  kind: CalendarItemKind;
  borderStyle: CalendarBorderStyle;
  workspaceId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  category: CalendarEventCategory;
  description: string;
  allDay: boolean;
  repeat: CalendarRepeat;
  alert: CalendarAlert;
  tags: string[];
  flagged: boolean;
  priority: CalendarPriority;
  location: string;
  reminderAt: string | null;
  createdHlc: string;
  updatedHlc: string;
}

export interface SaveCalendarEventResult {
  event: CalendarEventView;
  changed: boolean;
}

const ACTOR_USER = "user";
const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 4000;
const CATEGORIES: readonly CalendarEventCategory[] = ["study", "work", "game"];
const REPEATS: readonly CalendarRepeat[] = ["none", "daily", "weekly", "monthly", "yearly"];
const ALERTS: readonly CalendarAlert[] = ["none", "at-time", "5m", "15m", "30m", "1h", "1d"];
const PRIORITIES: readonly CalendarPriority[] = ["none", "low", "medium", "high"];
const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 40;
const MAX_LOCATION_LENGTH = 300;

/** Local-first calendar commands. Every mutation is an immutable log entry. */
export class CalendarService {
  constructor(private readonly ctx: ServiceContext) {}

  listEvents(from?: string, to?: string): CalendarEventView[] {
    const state = fold(this.ctx.storage.readEvents(0));
    return Object.values(state.calendarEvents)
      .filter((event) => !event.deletedHlc)
      .filter((event) => {
        if (from && Date.parse(event.endsAt) <= Date.parse(from)) return false;
        if (to && Date.parse(event.startsAt) >= Date.parse(to)) return false;
        return true;
      })
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id))
      .map(({ deletedHlc: _deletedHlc, ...event }) => event);
  }

  getEvent(id: string): CalendarEventView | undefined {
    return this.listEvents().find((event) => event.id === id);
  }

  createEvent(input: CalendarEventInput): CalendarEventView {
    const data = this.normalise(input, this.ctx.ids.newId());
    this.append({ type: "calendar.event_created", payload: { event: data } });
    const created = this.getEvent(data.id);
    if (!created) throw new Error("Calendar event vanished after create");
    return created;
  }

  updateEvent(id: string, input: CalendarEventInput): SaveCalendarEventResult {
    const current = this.getEvent(id);
    if (!current) throw new Error(`Calendar event not found: ${id}`);
    const data = this.normalise(input, id);
    const previous = {
      title: current.title,
      kind: current.kind,
      borderStyle: current.borderStyle,
      startsAt: current.startsAt,
      endsAt: current.endsAt,
      category: current.category,
      description: current.description,
      allDay: current.allDay,
      repeat: current.repeat,
      alert: current.alert,
      tags: current.tags,
      flagged: current.flagged,
      priority: current.priority,
      location: current.location,
      reminderAt: current.reminderAt,
    };
    if (canonicalJson(previous) === canonicalJson(dataWithoutId(data))) {
      return { event: current, changed: false };
    }
    this.append({ type: "calendar.event_updated", payload: { eventId: id, event: data } });
    const updated = this.getEvent(id);
    if (!updated) throw new Error("Calendar event vanished after update");
    return { event: updated, changed: true };
  }

  deleteEvent(id: string): void {
    if (!this.getEvent(id)) throw new Error(`Calendar event not found: ${id}`);
    this.append({ type: "calendar.event_deleted", payload: { eventId: id } });
  }

  private normalise(input: CalendarEventInput, id: string) {
    if (!input || typeof input.title !== "string" || !input.title.trim() || input.title.length > MAX_TITLE_LENGTH) {
      throw new Error("Invalid calendar event title");
    }
    if (typeof input.startsAt !== "string" || typeof input.endsAt !== "string") {
      throw new Error("Invalid calendar event date");
    }
    const start = Date.parse(input.startsAt);
    const end = Date.parse(input.endsAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      throw new Error("Calendar event end must be after its start");
    }
    if (!CATEGORIES.includes(input.category)) throw new Error("Invalid calendar event category");
    const kind = input.kind ?? "event";
    if (kind !== "event" && kind !== "frame") throw new Error("Invalid calendar item kind");
    const borderStyle = input.borderStyle ?? "solid";
    if (borderStyle !== "solid" && borderStyle !== "dashed") throw new Error("Invalid calendar border style");
    const description = input.description ?? "";
    if (typeof description !== "string" || description.length > MAX_DESCRIPTION_LENGTH) {
      throw new Error("Invalid calendar event description");
    }
    if (input.allDay !== undefined && typeof input.allDay !== "boolean") {
      throw new Error("Invalid all-day value");
    }

    const repeat = input.repeat ?? "none";
    if (!REPEATS.includes(repeat)) throw new Error("Invalid calendar repeat value");
    const alert = input.alert ?? "none";
    if (!ALERTS.includes(alert)) throw new Error("Invalid calendar alert value");
    const priority = input.priority ?? "none";
    if (!PRIORITIES.includes(priority)) throw new Error("Invalid calendar priority value");

    const rawTags: unknown = input.tags ?? [];
    if (!Array.isArray(rawTags) || rawTags.length > MAX_TAGS ||
      rawTags.some((tag) => typeof tag !== "string" || !tag.trim() || tag.trim().length > MAX_TAG_LENGTH)) {
      throw new Error("Invalid calendar tags");
    }
    const tags = [...new Set((rawTags as string[]).map((tag) => tag.trim()))];

    const flagged = input.flagged ?? false;
    if (typeof flagged !== "boolean") throw new Error("Invalid calendar flag value");

    const rawLocation: unknown = input.location ?? "";
    if (typeof rawLocation !== "string" || rawLocation.length > MAX_LOCATION_LENGTH) {
      throw new Error("Invalid calendar location");
    }

    const reminderAt = input.reminderAt ?? null;
    if (reminderAt !== null && (typeof reminderAt !== "string" || !Number.isFinite(Date.parse(reminderAt)))) {
      throw new Error("Invalid calendar reminder date");
    }

    return {
      id,
      kind,
      borderStyle,
      title: input.title.trim(),
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(end).toISOString(),
      category: input.category,
      description,
      allDay: input.allDay ?? false,
      repeat,
      alert,
      tags,
      flagged,
      priority,
      location: rawLocation.trim(),
      reminderAt: reminderAt === null ? null : new Date(reminderAt).toISOString(),
    };
  }

  private append(
    e: Pick<Extract<DomainEvent, { type: "calendar.event_created" | "calendar.event_updated" | "calendar.event_deleted" }>, "type" | "payload">,
  ): void {
    const event: DomainEvent = {
      eventId: this.ctx.ids.newId(),
      workspaceId: this.ctx.workspaceId,
      deviceId: this.ctx.deviceId,
      hlc: this.ctx.hlc.tick(),
      actor: ACTOR_USER,
      schemaVersion: e.type === "calendar.event_deleted" ? 1 : 4,
      ...e,
    } as DomainEvent;
    this.ctx.storage.commit([event]);
  }
}

function dataWithoutId<T extends { id: string }>(event: T): Omit<T, "id"> {
  const { id: _id, ...data } = event;
  return data;
}

import { canonicalJson, fold, type CalendarEventCategory, type DomainEvent } from "@kos/domain";
import type { ServiceContext } from "./context.js";

export interface CalendarEventInput {
  title: string;
  startsAt: string;
  endsAt: string;
  category: CalendarEventCategory;
  description?: string;
  allDay?: boolean;
}

export interface CalendarEventView {
  id: string;
  workspaceId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  category: CalendarEventCategory;
  description: string;
  allDay: boolean;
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
      startsAt: current.startsAt,
      endsAt: current.endsAt,
      category: current.category,
      description: current.description,
      allDay: current.allDay,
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
    const description = input.description ?? "";
    if (typeof description !== "string" || description.length > MAX_DESCRIPTION_LENGTH) {
      throw new Error("Invalid calendar event description");
    }
    if (input.allDay !== undefined && typeof input.allDay !== "boolean") {
      throw new Error("Invalid all-day value");
    }
    return {
      id,
      title: input.title.trim(),
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(end).toISOString(),
      category: input.category,
      description,
      allDay: input.allDay ?? false,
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
      schemaVersion: 1,
      ...e,
    } as DomainEvent;
    this.ctx.storage.commit([event]);
  }
}

function dataWithoutId(event: { id: string; title: string; startsAt: string; endsAt: string; category: CalendarEventCategory; description: string; allDay: boolean }) {
  const { id: _id, ...data } = event;
  return data;
}

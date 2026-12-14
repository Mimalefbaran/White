import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Plus,
  X,
  Pencil,
  Trash2,
} from "lucide-react";
import type { CalendarEventDto, CalendarEventInputDto } from "../../shared/ipc";

type EventCategory = CalendarEventInputDto["category"];
type EventDraft = {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  category: EventCategory;
  description: string;
  allDay: boolean;
};

const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;
const HOURS = [9, 10, 11, 12, 13, 14, 15];
const CATEGORIES: EventCategory[] = ["study", "work", "game"];

function startOfWeek(input: Date): Date {
  const date = new Date(input);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date;
}
function addDays(input: Date, count: number): Date {
  const date = new Date(input);
  date.setDate(date.getDate() + count);
  return date;
}
function dateInputValue(input: Date): string {
  const year = input.getFullYear();
  const month = String(input.getMonth() + 1).padStart(2, "0");
  const day = String(input.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
function timeInputValue(input: Date): string {
  return `${String(input.getHours()).padStart(2, "0")}:${String(input.getMinutes()).padStart(2, "0")}`;
}
function formatMonth(input: Date): string {
  const month = new Intl.DateTimeFormat("en-US", { month: "long" }).format(input);
  return `${month}, ${input.getFullYear()}`;
}
function formatTimeRange(startsAt: string, endsAt: string, allDay = false): string {
  if (allDay) return "All day";
  const formatter = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
  return `${formatter.format(new Date(startsAt))} – ${formatter.format(new Date(endsAt))}`;
}
function formatEventTime(event: CalendarEventDto): string {
  return formatTimeRange(event.startsAt, event.endsAt, event.allDay);
}
function makeDraft(date: Date, category: EventCategory = "study"): EventDraft {
  return {
    title: "",
    date: dateInputValue(date),
    startTime: "10:00",
    endTime: "11:00",
    category,
    description: "",
    allDay: false,
  };
}
function draftFromEvent(event: CalendarEventDto): EventDraft {
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  return {
    title: event.title,
    date: dateInputValue(start),
    startTime: timeInputValue(start),
    endTime: timeInputValue(end),
    category: event.category,
    description: event.description,
    allDay: event.allDay,
  };
}
function toEventInput(draft: EventDraft): CalendarEventInputDto {
  const start = new Date(`${draft.date}T${draft.allDay ? "00:00" : draft.startTime}:00`);
  const end = draft.allDay
    ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)
    : new Date(`${draft.date}T${draft.endTime}:00`);
  return {
    title: draft.title.trim(),
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    category: draft.category,
    description: draft.description,
    allDay: draft.allDay,
  };
}
function eventDay(event: CalendarEventDto): string {
  return dateInputValue(new Date(event.startsAt));
}
const GRID_START = 9 * 60;
const GRID_END = 15 * 60;
const GRID_HEIGHT_RATIO = 0.919;
const SNAP_MINUTES = 15;
type DragMode = "create" | "move" | "resize";
interface DragPreview {
  date: string;
  start: number;
  end: number;
  category: EventCategory;
  title: string;
  hideId?: string;
}

function rangePosition(startMinutes: number, endMinutes: number): { top: string; height: string } | null {
  if (endMinutes <= GRID_START || startMinutes >= GRID_END) return null;
  const top = Math.max(0, startMinutes - GRID_START);
  const bottom = Math.min(GRID_END, endMinutes);
  const duration = bottom - Math.max(GRID_START, startMinutes);
  return {
    top: `calc(${(top / (GRID_END - GRID_START)) * 100 * GRID_HEIGHT_RATIO}% + 5px)`,
    height: `calc(${(duration / (GRID_END - GRID_START)) * 100 * GRID_HEIGHT_RATIO}% - 10px)`,
  };
}
function eventPosition(event: CalendarEventDto): { top: string; height: string } | null {
  if (event.allDay) return null;
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  return rangePosition(
    start.getHours() * 60 + start.getMinutes(),
    end.getHours() * 60 + end.getMinutes(),
  );
}
function dateAtMinutes(date: string, minutes: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year!, month! - 1, day!, Math.floor(minutes / 60), minutes % 60, 0, 0).toISOString();
}
function snapMinutes(value: number): number {
  return Math.round(value / SNAP_MINUTES) * SNAP_MINUTES;
}

export function CalendarView({ createRequest = 0 }: { createRequest?: number }) {
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [events, setEvents] = useState<CalendarEventDto[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEventDto | null>(null);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [enabledCategories, setEnabledCategories] = useState<EventCategory[]>(CATEGORIES);
  const [defaultCategory, setDefaultCategory] = useState<EventCategory>("study");
  const [showCalendarMenu, setShowCalendarMenu] = useState(false);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const justDragged = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const handledCreateRequest = useRef(0);

  useEffect(() => {
    let cancelled = false;
    window.kos.listCalendarEvents()
      .then((loaded) => { if (!cancelled) setEvents(loaded); })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not load calendar events.");
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const days = useMemo(() => DAYS.map((label, index) => {
    const date = addDays(weekStart, index);
    const key = dateInputValue(date);
    return {
      label,
      date,
      key,
      number: String(date.getDate()).padStart(2, "0"),
      isToday: key === dateInputValue(new Date()),
    };
  }), [weekStart]);

  const visibleEvents = events.filter((event) => enabledCategories.includes(event.category));
  const openCreate = (date = new Date()) => {
    setEditingId(null);
    setDraft(makeDraft(date, defaultCategory));
    setSelectedEvent(null);
    setError(null);
  };
  const openEdit = (event: CalendarEventDto) => {
    setEditingId(event.id);
    setDraft(draftFromEvent(event));
    setSelectedEvent(null);
    setError(null);
  };
  useEffect(() => {
    if (createRequest <= handledCreateRequest.current) return;
    handledCreateRequest.current = createRequest;
    setEditingId(null);
    setDraft(makeDraft(weekStart, defaultCategory));
    setSelectedEvent(null);
    setError(null);
  }, [createRequest, weekStart]);

  const changeDraft = <K extends keyof EventDraft>(key: K, value: EventDraft[K]) => {
    setDraft((current) => current ? { ...current, [key]: value } : current);
  };

  const handleSave = async (formEvent: FormEvent<HTMLFormElement>) => {
    formEvent.preventDefault();
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const input = toEventInput(draft);
      if (editingId) {
        const result = await window.kos.updateCalendarEvent({ id: editingId, event: input });
        setEvents((current) => current.map((event) => event.id === editingId ? result.event : event));
      } else {
        const created = await window.kos.createCalendarEvent(input);
        setEvents((current) => [...current, created].sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
      }
      setDraft(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save calendar event.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (event: CalendarEventDto) => {
    setError(null);
    try {
      await window.kos.deleteCalendarEvent(event.id);
      setEvents((current) => current.filter((entry) => entry.id !== event.id));
      setSelectedEvent(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete calendar event.");
    }
  };

  const toggleCategory = (category: EventCategory) => {
    setEnabledCategories((current) => current.includes(category)
      ? current.filter((entry) => entry !== category)
      : [...current, category]);
  };

  const pointerSlot = (clientX: number, clientY: number) => {
    const grid = gridRef.current;
    const firstLane = grid?.querySelector<HTMLElement>(".calendar-day-lane");
    if (!grid || !firstLane) return null;
    const gridRect = grid.getBoundingClientRect();
    const laneRect = firstLane.getBoundingClientRect();
    const columnWidth = (gridRect.width - 28) / 7;
    const column = Math.max(0, Math.min(6, Math.floor((clientX - gridRect.left - 28) / columnWidth)));
    const activeHeight = laneRect.height * GRID_HEIGHT_RATIO;
    const fraction = Math.max(0, Math.min(1, (clientY - laneRect.top) / activeHeight));
    return {
      column,
      minutes: GRID_START + fraction * (GRID_END - GRID_START),
    };
  };

  const saveDraggedEvent = async (preview: DragPreview, source?: CalendarEventDto) => {
    setError(null);
    try {
      if (source) {
        const result = await window.kos.updateCalendarEvent({
          id: source.id,
          event: {
            title: source.title,
            startsAt: dateAtMinutes(preview.date, preview.start),
            endsAt: dateAtMinutes(preview.date, preview.end),
            category: source.category,
            description: source.description,
            allDay: false,
          },
        });
        setEvents((current) => current.map((event) => event.id === source.id ? result.event : event));
      } else {
        const created = await window.kos.createCalendarEvent({
          title: "New event",
          startsAt: dateAtMinutes(preview.date, preview.start),
          endsAt: dateAtMinutes(preview.date, preview.end),
          category: preview.category,
          description: "",
          allDay: false,
        });
        setEvents((current) => [...current, created].sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
        setSelectedEvent(created);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save calendar event.");
    }
  };

  const beginDrag = (down: ReactPointerEvent, mode: DragMode, source?: CalendarEventDto, createDate?: string) => {
    if (down.button !== 0 || !gridRef.current) return;
    down.stopPropagation();
    const origin = { x: down.clientX, y: down.clientY };
    const first = pointerSlot(origin.x, origin.y);
    if (!first) return;
    const sourceStart = source ? new Date(source.startsAt).getHours() * 60 + new Date(source.startsAt).getMinutes() : 0;
    const sourceEnd = source ? new Date(source.endsAt).getHours() * 60 + new Date(source.endsAt).getMinutes() : 0;
    const duration = sourceEnd - sourceStart;
    const grabOffset = source ? first.minutes - sourceStart : 0;
    const anchor = Math.floor(first.minutes / SNAP_MINUTES) * SNAP_MINUTES;
    let current: DragPreview | null = null;
    let moved = false;

    const onMove = (event: PointerEvent) => {
      if (!moved && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < 4) return;
      moved = true;
      const point = pointerSlot(event.clientX, event.clientY);
      if (!point) return;
      if (mode === "create") {
        const lower = Math.min(anchor, point.minutes);
        const upper = Math.max(anchor, point.minutes);
        const start = Math.max(GRID_START, Math.min(GRID_END - SNAP_MINUTES, Math.floor(lower / SNAP_MINUTES) * SNAP_MINUTES));
        const end = Math.max(start + SNAP_MINUTES, Math.min(GRID_END, Math.ceil(upper / SNAP_MINUTES) * SNAP_MINUTES));
        current = { date: createDate ?? days[first.column]!.key, start, end, category: defaultCategory, title: "New event" };
      } else if (source && mode === "move") {
        const start = Math.max(GRID_START, Math.min(GRID_END - duration, snapMinutes(point.minutes - grabOffset)));
        current = {
          date: days[point.column]!.key,
          start,
          end: start + duration,
          category: source.category,
          title: source.title,
          hideId: source.id,
        };
      } else if (source) {
        const end = Math.max(sourceStart + SNAP_MINUTES, Math.min(GRID_END, snapMinutes(point.minutes)));
        current = {
          date: eventDay(source),
          start: sourceStart,
          end,
          category: source.category,
          title: source.title,
          hideId: source.id,
        };
      }
      setDragPreview(current);
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
    const onCancel = () => {
      cleanup();
      setDragPreview(null);
    };
    const onUp = () => {
      cleanup();
      setDragPreview(null);
      if (!moved || !current) return;
      justDragged.current = true;
      window.setTimeout(() => { justDragged.current = false; }, 0);
      if (mode === "create") void saveDraggedEvent(current);
      else if (source && (current.date !== eventDay(source) || current.start !== sourceStart || current.end !== sourceEnd)) {
        void saveDraggedEvent(current, source);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const chooseCalendar = (category: EventCategory) => {
    setDefaultCategory(category);
    setEnabledCategories((current) => current.includes(category) ? current : [...current, category]);
    setShowCalendarMenu(false);
  };

  return (
    <section className="calendar-view" aria-label="Weekly calendar">
      <div className="calendar-navigation">
        <div className="calendar-navigation__crumbs">
          <button type="button" className="calendar-icon-button" aria-label="Previous page"><ChevronLeft size={18} /></button>
          <button type="button" className="calendar-icon-button" aria-label="Next page"><ChevronRight size={18} /></button>
          <span className="calendar-crumb">Calendar</span><ChevronRight className="calendar-crumb__separator" size={16} />
          <span className="calendar-crumb">Work</span><ChevronRight className="calendar-crumb__separator" size={16} />
          <span className="calendar-crumb calendar-crumb--current">Week View</span>
        </div>
        <div className="calendar-navigation__controls">
          <button type="button" className="calendar-icon-button" aria-label="Previous week" onClick={() => setWeekStart((value) => addDays(value, -7))}><ChevronLeft size={18} /></button>
          <button type="button" className="calendar-today" onClick={() => setWeekStart(startOfWeek(new Date()))}>Today</button>
          <button type="button" className="calendar-icon-button" aria-label="Next week" onClick={() => setWeekStart((value) => addDays(value, 7))}><ChevronRight size={18} /></button>
          <button type="button" className="calendar-icon-button calendar-more" aria-label="More calendar options"><MoreHorizontal size={18} /></button>
        </div>
      </div>

      <header className="calendar-heading">
        <h1>{formatMonth(weekStart)}</h1>
        <div className="calendar-summary">
          <span>{events.length} {events.length === 1 ? "event" : "events"}</span>
          <span className="calendar-summary__divider" />
          <span>4 Tasks</span>
          <span className="calendar-summary__divider" />
          {CATEGORIES.map((category) => (
            <button type="button" key={category} className={enabledCategories.includes(category) ? "calendar-legend calendar-legend--enabled" : "calendar-legend calendar-legend--disabled"} onClick={() => toggleCategory(category)} aria-pressed={enabledCategories.includes(category)}>
              <i className={`calendar-dot calendar-dot--${category}`} />{category[0]!.toUpperCase() + category.slice(1)}
            </button>
          ))}
          <div className="calendar-add-wrap">
            <button type="button" className="calendar-add" aria-label="Add Calendar" aria-expanded={showCalendarMenu} onClick={() => setShowCalendarMenu((value) => !value)}>
              <Plus size={15} /> Add Calendar
            </button>
            {showCalendarMenu && (
              <div className="calendar-add-menu" role="menu" aria-label="Choose a calendar">
                <strong>Choose a calendar</strong>
                {CATEGORIES.map((category) => (
                  <button type="button" role="menuitem" key={category} aria-label={`Use ${category} calendar`} onClick={() => chooseCalendar(category)}>
                    <i className={`calendar-dot calendar-dot--${category}`} />
                    <span>{category[0]!.toUpperCase() + category.slice(1)}</span>
                    <small>{defaultCategory === category ? "Default" : "Use for new events"}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      {error && <div className="calendar-error" role="alert">{error}</div>}
      <div className="calendar-week-grid" ref={gridRef}>
        <div className="calendar-corner" />
        {days.map((day) => (
          <div className={day.isToday ? "calendar-day-heading calendar-day-heading--selected" : "calendar-day-heading"} key={day.key}>
            <span>{day.label}</span><strong>{day.number}</strong>
          </div>
        ))}
        <div className="calendar-all-day-label">All day</div>
        {days.map((day) => (
          <div className="calendar-all-day-cell" key={day.key + "-all"}>
            {visibleEvents.filter((event) => event.allDay && eventDay(event) === day.key).map((event) => (
              <button type="button" key={event.id} className={`calendar-event calendar-event--${event.category} calendar-event--all-day`} onClick={() => setSelectedEvent(event)}>
                <strong>{event.title}</strong>
              </button>
            ))}
          </div>
        ))}
        <div className="calendar-time-axis">{HOURS.map((hour) => <span key={hour}>{String(hour).padStart(2, "0")}</span>)}</div>
        {days.map((day, index) => {
          const dayEvents = visibleEvents.filter((event) => !event.allDay && eventDay(event) === day.key);
          const now = new Date();
          const showNow = day.isToday && now.getHours() >= 9 && now.getHours() < 15;
          return (
            <div
              className={day.isToday ? "calendar-day-lane calendar-day-lane--selected" : "calendar-day-lane"}
              key={day.key + "-lane"}
              style={{ gridColumn: index + 2, gridRow: 3 }}
              onPointerDown={(pointer) => {
                if (pointer.target === pointer.currentTarget) beginDrag(pointer, "create", undefined, day.key);
              }}
            >
              {showNow && <div className="calendar-now-line" style={{ top: `${((now.getHours() * 60 + now.getMinutes() - 540) / 360) * 91.9}%` }}><i /></div>}
              {dayEvents.map((event) => {
                const position = eventPosition(event);
                if (!position) return null;
                return (
                  <button
                    type="button"
                    key={event.id}
                    className={`calendar-event calendar-event--${event.category}`}
                    style={{ ...position, visibility: dragPreview?.hideId === event.id ? "hidden" : undefined }}
                    onPointerDown={(pointer) => beginDrag(pointer, "move", event)}
                    onClick={() => { if (!justDragged.current) setSelectedEvent(event); }}
                    aria-label={`${event.title}, ${formatEventTime(event)}`}
                  >
                    <span className="calendar-event__grip" />
                    <strong>{event.title}</strong>
                    <small>{formatEventTime(event)}</small>
                    <span className="calendar-event__grip calendar-event__grip--bottom" />
                    <span className="calendar-event__resize" onPointerDown={(pointer) => beginDrag(pointer, "resize", event)} />
                  </button>
                );
              })}
              {dragPreview && dragPreview.date === day.key && (
                <div
                  className={`calendar-event calendar-event--${dragPreview.category} calendar-event--preview`}
                  style={rangePosition(dragPreview.start, dragPreview.end) ?? undefined}
                >
                  <strong>{dragPreview.title}</strong>
                  <small>{formatTimeRange(
                    dateAtMinutes(dragPreview.date, dragPreview.start),
                    dateAtMinutes(dragPreview.date, dragPreview.end),
                  )}</small>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {loading && <div className="calendar-loading">Loading events…</div>}
      {selectedEvent && (
        <div className="calendar-detail-backdrop" onClick={() => setSelectedEvent(null)}>
          <div className="calendar-event-detail" role="dialog" aria-modal="true" aria-label={selectedEvent.title} onClick={(event) => event.stopPropagation()}>
            <button type="button" className="calendar-detail-close" aria-label="Close event details" onClick={() => setSelectedEvent(null)}><X size={17} /></button>
            <span className={`calendar-detail-dot calendar-detail-dot--${selectedEvent.category}`} />
            <h2>{selectedEvent.title}</h2><p>{selectedEvent.description || selectedEvent.category[0]!.toUpperCase() + selectedEvent.category.slice(1)}</p>
            <span className="calendar-detail-time">{new Intl.DateTimeFormat("en-US", { dateStyle: "full" }).format(new Date(selectedEvent.startsAt))}</span>
            <span className="calendar-detail-time">{formatEventTime(selectedEvent)}</span>
            <div className="calendar-detail-actions">
              <button type="button" onClick={() => openEdit(selectedEvent)}><Pencil size={14} /> Edit</button>
              <button type="button" className="calendar-delete-button" onClick={() => void handleDelete(selectedEvent)}><Trash2 size={14} /> Delete</button>
            </div>
          </div>
        </div>
      )}

      {draft && (
        <div className="calendar-detail-backdrop" onClick={() => !saving && setDraft(null)}>
          <form className="calendar-event-form" role="dialog" aria-modal="true" aria-label={editingId ? "Edit event" : "Add event"} onSubmit={(event) => void handleSave(event)} onClick={(event) => event.stopPropagation()}>
            <div className="calendar-form-heading">
              <h2>{editingId ? "Edit event" : "New event"}</h2>
              <button type="button" className="calendar-detail-close" aria-label="Close event form" onClick={() => setDraft(null)}><X size={17} /></button>
            </div>
            <label>Title<input autoFocus required maxLength={200} value={draft.title} onChange={(event) => changeDraft("title", event.target.value)} placeholder="Event title" /></label>
            <label>Date<input type="date" required value={draft.date} onChange={(event) => changeDraft("date", event.target.value)} /></label>
            <label className="calendar-all-day-toggle"><input type="checkbox" checked={draft.allDay} onChange={(event) => changeDraft("allDay", event.target.checked)} /> All-day event</label>
            {!draft.allDay && (
              <div className="calendar-form-time-row">
                <label>Starts<input type="time" required value={draft.startTime} onChange={(event) => changeDraft("startTime", event.target.value)} /></label>
                <label>Ends<input type="time" required value={draft.endTime} onChange={(event) => changeDraft("endTime", event.target.value)} /></label>
              </div>
            )}
            <label>Calendar<select value={draft.category} onChange={(event) => changeDraft("category", event.target.value as EventCategory)}>
              <option value="study">Study</option><option value="work">Work</option><option value="game">Game</option>
            </select></label>
            <label>Description<textarea rows={3} maxLength={4000} value={draft.description} onChange={(event) => changeDraft("description", event.target.value)} placeholder="Notes (optional)" /></label>
            {error && <div className="calendar-error" role="alert">{error}</div>}
            <div className="calendar-form-actions">
              <button type="button" onClick={() => setDraft(null)} disabled={saving}>Cancel</button>
              <button type="submit" disabled={saving}>{saving ? "Saving…" : editingId ? "Save changes" : "Create event"}</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

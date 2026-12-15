import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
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
type CalendarItemKind = NonNullable<CalendarEventInputDto["kind"]>;
type CalendarBorderStyle = NonNullable<CalendarEventInputDto["borderStyle"]>;
type ViewMode = "week" | "month";
type DragMode = "create" | "move" | "resize";
type EventDraft = {
  kind: CalendarItemKind;
  borderStyle: CalendarBorderStyle;
  title: string;
  date: string;
  endDate: string;
  startTime: string;
  endTime: string;
  category: EventCategory;
  description: string;
  allDay: boolean;
  repeat: NonNullable<CalendarEventInputDto["repeat"]>;
  alert: NonNullable<CalendarEventInputDto["alert"]>;
  tagsText: string;
  flagged: boolean;
  priority: NonNullable<CalendarEventInputDto["priority"]>;
  location: string;
  reminderAt: string;
};
interface DragPreview {
  date: string;
  start: number;
  end: number;
  category: EventCategory;
  title: string;
  hideId?: string;
}
interface TimedSegment {
  event: CalendarEventDto;
  start: number;
  end: number;
}
interface PlacedTimedSegment extends TimedSegment {
  lane: number;
  lanes: number;
}
interface AllDayPlacement {
  event: CalendarEventDto;
  column: number;
  span: number;
  row: number;
  continues: boolean;
}
interface MonthPlacement extends AllDayPlacement {
  timed: boolean;
  start?: number;
}

const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const CATEGORIES: EventCategory[] = ["study", "work", "game"];
const HOUR_PX = 72;
const PX_PER_MINUTE = HOUR_PX / 60;
const TIME_GUTTER = 28;
const SNAP_MINUTES = 15;

function dateInputValue(input: Date): string {
  const year = input.getFullYear();
  const month = String(input.getMonth() + 1).padStart(2, "0");
  const day = String(input.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
function dateFromKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year!, month! - 1, day!);
}
function addDays(input: Date, count: number): Date {
  const date = new Date(input);
  date.setDate(date.getDate() + count);
  return date;
}
function addDaysKey(key: string, count: number): string {
  return dateInputValue(addDays(dateFromKey(key), count));
}
function dayDifference(from: string, to: string): number {
  const a = dateFromKey(from);
  const b = dateFromKey(to);
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000);
}
function startOfWeek(input: Date): Date {
  const date = new Date(input);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date;
}
function timeInputValue(input: Date): string {
  return `${String(input.getHours()).padStart(2, "0")}:${String(input.getMinutes()).padStart(2, "0")}`;
}
function timeAtMinutes(minutes: number): string {
  const value = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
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
function dateTimeLocalValue(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function titleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
function eventDay(event: CalendarEventDto): string {
  return dateInputValue(new Date(event.startsAt));
}
function eventLastDay(event: CalendarEventDto): string {
  const end = new Date(event.endsAt);
  const endDate = dateInputValue(end);
  const endsAtMidnight = end.getHours() === 0 && end.getMinutes() === 0 && end.getSeconds() === 0 && end.getMilliseconds() === 0;
  return endsAtMidnight ? addDaysKey(endDate, -1) : endDate;
}
function eventStartMinutes(event: CalendarEventDto): number {
  const date = new Date(event.startsAt);
  return date.getHours() * 60 + date.getMinutes();
}
function eventEndMinutes(event: CalendarEventDto): number {
  const date = new Date(event.endsAt);
  return date.getHours() * 60 + date.getMinutes();
}
function makeDraft(date: Date, category: EventCategory = "study", kind: CalendarItemKind = "event"): EventDraft {
  return {
    kind,
    borderStyle: "solid",
    title: "",
    date: dateInputValue(date),
    endDate: dateInputValue(date),
    startTime: "10:00",
    endTime: "11:00",
    category,
    description: "",
    allDay: false,
    repeat: "none",
    alert: "none",
    tagsText: "",
    flagged: false,
    priority: "none",
    location: "",
    reminderAt: "",
  };
}
function draftFromEvent(event: CalendarEventDto): EventDraft {
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  return {
    kind: event.kind ?? "event",
    borderStyle: event.borderStyle ?? "solid",
    title: event.title,
    date: dateInputValue(start),
    endDate: event.allDay ? addDaysKey(dateInputValue(end), -1) : dateInputValue(end),
    startTime: timeInputValue(start),
    endTime: timeInputValue(end),
    category: event.category,
    description: event.description,
    allDay: event.allDay,
    repeat: event.repeat ?? "none",
    alert: event.alert ?? "none",
    tagsText: (event.tags ?? []).join(", "),
    flagged: event.flagged ?? false,
    priority: event.priority ?? "none",
    location: event.location ?? "",
    reminderAt: dateTimeLocalValue(event.reminderAt),
  };
}
function toEventInput(draft: EventDraft): CalendarEventInputDto {
  const start = draft.allDay
    ? new Date(`${draft.date}T00:00:00`)
    : new Date(`${draft.date}T${draft.startTime}:00`);
  let end: Date;
  if (draft.allDay) {
    end = addDays(dateFromKey(draft.endDate || draft.date), 1);
  } else {
    end = new Date(`${draft.date}T${draft.endTime}:00`);
    if (end.getTime() <= start.getTime()) end = addDays(end, 1);
  }
  return {
    kind: draft.kind,
    borderStyle: draft.borderStyle,
    title: draft.title.trim(),
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    category: draft.category,
    description: draft.description,
    allDay: draft.allDay,
    repeat: draft.repeat,
    alert: draft.alert,
    tags: [...new Set(draft.tagsText.split(",").map((tag) => tag.trim()).filter(Boolean))],
    flagged: draft.flagged,
    priority: draft.priority,
    location: draft.location.trim(),
    reminderAt: draft.reminderAt ? new Date(draft.reminderAt).toISOString() : null,
  };
}
function dateAtMinutes(date: string, minutes: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const wholeDay = Math.floor(minutes / 1440);
  const withinDay = ((minutes % 1440) + 1440) % 1440;
  return new Date(year!, month! - 1, day! + wholeDay, Math.floor(withinDay / 60), withinDay % 60, 0, 0).toISOString();
}
function snapMinutes(value: number): number {
  return Math.round(value / SNAP_MINUTES) * SNAP_MINUTES;
}
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
function makeDays(start: Date) {
  return DAYS.map((label, index) => {
    const date = addDays(start, index);
    const key = dateInputValue(date);
    return {
      label,
      date,
      key,
      number: String(date.getDate()).padStart(2, "0"),
      isToday: key === dateInputValue(new Date()),
    };
  });
}
function monthWeeks(monthAnchor: Date, today: string) {
  const first = new Date(monthAnchor.getFullYear(), monthAnchor.getMonth(), 1);
  const last = new Date(monthAnchor.getFullYear(), monthAnchor.getMonth() + 1, 0);
  const start = startOfWeek(first);
  const end = addDays(startOfWeek(last), 6);
  const result: Array<Array<{ key: string; day: number; inMonth: boolean; isToday: boolean }>> = [];
  for (let cursor = new Date(start); cursor <= end; cursor = addDays(cursor, 1)) {
    if (result.length === 0 || result[result.length - 1]!.length === 7) result.push([]);
    const key = dateInputValue(cursor);
    result[result.length - 1]!.push({
      key,
      day: cursor.getDate(),
      inMonth: cursor.getMonth() === monthAnchor.getMonth(),
      isToday: key === today,
    });
  }
  return result;
}
function timedSegment(event: CalendarEventDto, date: string): TimedSegment | null {
  if (event.allDay) return null;
  const first = eventDay(event);
  const last = eventLastDay(event);
  if (date < first || date > last) return null;
  const start = date === first ? eventStartMinutes(event) : 0;
  const end = date === last ? (eventEndMinutes(event) || 1440) : 1440;
  if (end <= start) return null;
  return { event, start, end };
}
function layoutTimedSegments(events: TimedSegment[]): PlacedTimedSegment[] {
  const sorted = [...events].sort((a, b) => a.start - b.start || b.end - a.end);
  const output: PlacedTimedSegment[] = [];
  let cluster: PlacedTimedSegment[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const closeCluster = () => {
    for (const placed of cluster) placed.lanes = laneEnds.length;
    output.push(...cluster);
    cluster = [];
    laneEnds = [];
    clusterEnd = -1;
  };
  for (const segment of sorted) {
    if (cluster.length && segment.start >= clusterEnd) closeCluster();
    let lane = laneEnds.findIndex((end) => end <= segment.start);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(0);
    }
    laneEnds[lane] = segment.end;
    clusterEnd = Math.max(clusterEnd, segment.end);
    cluster.push({ ...segment, lane, lanes: 1 });
  }
  closeCluster();
  return output;
}
function layoutAllDay(events: CalendarEventDto[], days: string[]): AllDayPlacement[] {
  const busy: boolean[][] = days.map(() => []);
  const first = days[0]!;
  const last = days[days.length - 1]!;
  const candidates = events.filter((event) => event.allDay).flatMap((event) => {
    const start = eventDay(event);
    const end = eventLastDay(event);
    if (end < first || start > last) return [];
    return {
      event,
      start: Math.max(0, dayDifference(first, start)),
      end: Math.min(days.length - 1, dayDifference(first, end)),
      continues: start < first,
    };
  }).sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const result: AllDayPlacement[] = [];
  for (const item of candidates) {
    let row = 0;
    while (busy.slice(item.start, item.end + 1).some((column) => column[row])) row++;
    for (let column = item.start; column <= item.end; column++) busy[column]![row] = true;
    result.push({
      event: item.event,
      column: item.start,
      span: item.end - item.start + 1,
      row,
      continues: item.continues,
    });
  }
  return result;
}
function layoutMonthWeek(dates: string[], events: CalendarEventDto[]): MonthPlacement[] {
  const first = dates[0]!;
  const last = dates[6]!;
  const busy: boolean[][] = dates.map(() => []);
  const output: MonthPlacement[] = [];
  const allDay = layoutAllDay(events.filter((event) => event.allDay), dates);
  for (const item of allDay) {
    for (let column = item.column; column < item.column + item.span; column++) busy[column]![item.row] = true;
    output.push({ ...item, timed: false });
  }
  dates.forEach((date, column) => {
    const dayItems = events
      .map((event) => timedSegment(event, date))
      .filter((segment): segment is TimedSegment => segment !== null)
      .sort((a, b) => a.start - b.start);
    for (const segment of dayItems) {
      let row = 0;
      while (busy[column]![row]) row++;
      busy[column]![row] = true;
      output.push({
        event: segment.event,
        column,
        span: 1,
        row,
        continues: false,
        timed: true,
        start: segment.start,
      });
    }
  });
  return output;
}

export function CalendarView() {
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [viewMode, setViewMode] = useState<ViewMode>("week");
  const [events, setEvents] = useState<CalendarEventDto[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEventDto | null>(null);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [enabledCategories, setEnabledCategories] = useState<EventCategory[]>(CATEGORIES);
  const [defaultCategory, setDefaultCategory] = useState<EventCategory>("study");
  const [showCalendarMenu, setShowCalendarMenu] = useState(false);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const justDragged = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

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

  useLayoutEffect(() => {
    if (viewMode === "week" && scrollerRef.current) {
      scrollerRef.current.scrollTop = 9 * HOUR_PX;
    }
  }, [viewMode]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      if (event.altKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        setViewMode("month");
      } else if (event.altKey && event.key.toLowerCase() === "w") {
        event.preventDefault();
        setViewMode("week");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const todayKey = dateInputValue(new Date());
  const weekDays = useMemo(() => makeDays(weekStart), [weekStart]);
  const monthAnchor = useMemo(() => new Date(weekStart.getFullYear(), weekStart.getMonth(), 1), [weekStart]);
  const monthRows = useMemo(() => monthWeeks(monthAnchor, todayKey), [monthAnchor, todayKey]);
  const visibleEvents = events.filter((event) => enabledCategories.includes(event.category));
  const visibleStart = viewMode === "week" ? weekDays[0]!.key : monthRows[0]![0]!.key;
  const visibleEnd = viewMode === "week" ? weekDays[6]!.key : monthRows[monthRows.length - 1]![6]!.key;
  const rangedEvents = visibleEvents.filter((event) => eventLastDay(event) >= visibleStart && eventDay(event) <= visibleEnd);
  const allDayPlacements = useMemo(
    () => layoutAllDay(rangedEvents, weekDays.map((day) => day.key)),
    [rangedEvents, weekDays],
  );
  const allDayRows = Math.max(1, ...allDayPlacements.map((item) => item.row + 1));

  const openCreate = (date = new Date(), kind: CalendarItemKind = "event") => {
    setEditingId(null);
    setDraft(makeDraft(date, defaultCategory, kind));
    setSelectedEvent(null);
    setError(null);
  };
  const openCreateAt = (date: Date, minute: number, duration = 60) => {
    const start = clamp(snapMinutes(minute), 0, 1439);
    const end = start + duration;
    const next = {
      ...makeDraft(date, defaultCategory),
      startTime: timeAtMinutes(start),
      endTime: timeAtMinutes(end === 1440 ? 0 : end),
    };
    setEditingId(null);
    setDraft(next);
    setSelectedEvent(null);
    setError(null);
  };
  const openEdit = (event: CalendarEventDto) => {
    setEditingId(event.id);
    setDraft(draftFromEvent(event));
    setSelectedEvent(null);
    setError(null);
  };

  const changeDraft = <K extends keyof EventDraft>(key: K, value: EventDraft[K]) => {
    setDraft((current) => current ? { ...current, [key]: value } : current);
  };

  const updateEventList = (next: CalendarEventDto) => {
    setEvents((current) => {
      const exists = current.some((event) => event.id === next.id);
      return (exists ? current.map((event) => event.id === next.id ? next : event) : [...current, next])
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    });
  };

  const handleSave = async (formEvent: FormEvent<HTMLFormElement>) => {
    formEvent.preventDefault();
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      if (draft.allDay && draft.endDate < draft.date) throw new Error("End date must be on or after start date.");
      const input = toEventInput(draft);
      if (editingId) {
        const result = await window.kos.updateCalendarEvent({ id: editingId, event: input });
        updateEventList(result.event);
      } else {
        const created = await window.kos.createCalendarEvent(input);
        updateEventList(created);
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
    const body = timelineRef.current;
    if (!body) return null;
    const rect = body.getBoundingClientRect();
    const columnWidth = (rect.width - TIME_GUTTER) / 7;
    const column = clamp(Math.floor((clientX - rect.left - TIME_GUTTER) / columnWidth), 0, 6);
    const minutes = clamp((clientY - rect.top) / PX_PER_MINUTE, 0, 1440);
    return { column, minutes };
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
            kind: source.kind,
            borderStyle: source.borderStyle,
            repeat: source.repeat,
            alert: source.alert,
            tags: source.tags,
            flagged: source.flagged,
            priority: source.priority,
            location: source.location,
            reminderAt: source.reminderAt,
          },
        });
        updateEventList(result.event);
      } else {
        const created = await window.kos.createCalendarEvent({
          kind: "event",
          title: "New event",
          startsAt: dateAtMinutes(preview.date, preview.start),
          endsAt: dateAtMinutes(preview.date, preview.end),
          category: preview.category,
          description: "",
          allDay: false,
        });
        updateEventList(created);
        setSelectedEvent(created);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save calendar event.");
    }
  };

  const beginDrag = (down: ReactPointerEvent, mode: DragMode, source?: CalendarEventDto, createDate?: string) => {
    if (down.button !== 0 || !timelineRef.current) return;
    down.stopPropagation();
    const origin = { x: down.clientX, y: down.clientY };
    const first = pointerSlot(origin.x, origin.y);
    if (!first) return;
    const sourceStart = source ? eventStartMinutes(source) : 0;
    const sourceEndDate = source ? new Date(source.endsAt) : null;
    const sourceEnd = source
      ? eventEndMinutes(source) + (sourceEndDate && dateInputValue(sourceEndDate) > eventDay(source) ? 1440 : 0)
      : 0;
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
        const start = clamp(Math.floor(lower / SNAP_MINUTES) * SNAP_MINUTES, 0, 1440 - SNAP_MINUTES);
        const end = clamp(Math.max(start + SNAP_MINUTES, Math.ceil(upper / SNAP_MINUTES) * SNAP_MINUTES), SNAP_MINUTES, 1440);
        current = { date: createDate ?? weekDays[first.column]!.key, start, end, category: defaultCategory, title: "New event" };
      } else if (source && mode === "move") {
        const start = clamp(snapMinutes(point.minutes - grabOffset), 0, 1440 - duration);
        current = {
          date: weekDays[point.column]!.key,
          start,
          end: start + duration,
          category: source.category,
          title: source.title,
          hideId: source.id,
        };
      } else if (source) {
        const end = clamp(snapMinutes(point.minutes), sourceStart + SNAP_MINUTES, 1440);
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

    function cleanup() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    }
    function onCancel() {
      cleanup();
      setDragPreview(null);
    }
    function onUp() {
      cleanup();
      setDragPreview(null);
      if (!moved || !current) return;
      justDragged.current = true;
      window.setTimeout(() => { justDragged.current = false; }, 0);
      if (mode === "create") void saveDraggedEvent(current);
      else if (source && (current.date !== eventDay(source) || current.start !== sourceStart || current.end !== sourceEnd)) {
        void saveDraggedEvent(current, source);
      }
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const chooseCalendar = (category: EventCategory) => {
    setDefaultCategory(category);
    setEnabledCategories((current) => current.includes(category) ? current : [...current, category]);
    setShowCalendarMenu(false);
  };

  const shift = (amount: number) => {
    setWeekStart((current) => {
      if (viewMode === "week") return addDays(current, amount * 7);
      return new Date(current.getFullYear(), current.getMonth() + amount, 1);
    });
  };
  const goToday = () => {
    const now = new Date();
    setWeekStart(viewMode === "week" ? startOfWeek(now) : new Date(now.getFullYear(), now.getMonth(), 1));
  };

  const renderEventAction = (event: CalendarEventDto) => ({
    onClick: () => { if (!justDragged.current) setSelectedEvent(event); },
    onKeyDown: (key: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (key.key === "Enter") {
        key.preventDefault();
        setSelectedEvent(event);
      } else if (key.key === "Delete" || key.key === "Backspace") {
        key.preventDefault();
        void handleDelete(event);
      }
    },
  });

  const dayKeys = weekDays.map((day) => day.key);
  const monthDate = new Date(weekStart.getFullYear(), weekStart.getMonth(), 1);
  const currentTitle = viewMode === "week" ? formatMonth(weekStart) : formatMonth(monthDate);

  return (
    <section className="calendar-view" aria-label="Calendar">
      <div className="calendar-navigation">
        <div className="calendar-navigation__crumbs">
          <button type="button" className="calendar-icon-button" aria-label="Previous page"><ChevronLeft size={18} /></button>
          <button type="button" className="calendar-icon-button" aria-label="Next page"><ChevronRight size={18} /></button>
          <span className="calendar-crumb">Calendar</span><ChevronRight className="calendar-crumb__separator" size={16} />
          <span className="calendar-crumb">Work</span><ChevronRight className="calendar-crumb__separator" size={16} />
          <span className="calendar-crumb calendar-crumb--current">{viewMode === "week" ? "Week View" : "Month View"}</span>
        </div>
        <div className="calendar-navigation__controls">
          <button type="button" className="calendar-icon-button" aria-label={viewMode === "week" ? "Previous week" : "Previous month"} onClick={() => shift(-1)}><ChevronLeft size={18} /></button>
          <button type="button" className="calendar-today" onClick={goToday}>Today</button>
          <button type="button" className="calendar-icon-button" aria-label={viewMode === "week" ? "Next week" : "Next month"} onClick={() => shift(1)}><ChevronRight size={18} /></button>
          <button type="button" className="calendar-icon-button calendar-more" aria-label="More calendar options"><MoreHorizontal size={18} /></button>
        </div>
      </div>

      <header className="calendar-heading">
        <h1>{currentTitle}</h1>
        <div className="calendar-summary">
          <span>{rangedEvents.length} {rangedEvents.length === 1 ? "event" : "events"}</span>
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
          <button type="button" className="calendar-add calendar-add--frame" onClick={() => openCreate(new Date(), "frame")}>
            <Plus size={15} /> Add Frame
          </button>
        </div>
      </header>

      {error && <div className="calendar-error" role="alert">{error}</div>}

      {viewMode === "week" ? (
        <div className="calendar-week-grid" ref={gridRef} style={{ gridTemplateRows: `68px ${Math.max(24, allDayRows * 22 + 2)}px minmax(0, 1fr)` }}>
          <div className="calendar-corner" />
          {weekDays.map((day) => (
            <button type="button" className={day.isToday ? "calendar-day-heading calendar-day-heading--selected" : "calendar-day-heading"} key={day.key} data-date={day.key} onClick={() => openCreate(day.date)}>
              <span>{day.label}</span><strong>{day.number}</strong>
            </button>
          ))}

          <div className="calendar-all-day-label">All day</div>
          {weekDays.map((day) => (
            <div className="calendar-all-day-cell" key={day.key + "-all"} />
          ))}
          <div className="calendar-all-day-events" style={{ gridColumn: "2 / span 7", gridRow: 2 }}>
            {allDayPlacements.map((item) => (
              <button
                type="button"
                key={item.event.id}
                className={`calendar-event calendar-event--${item.event.category} calendar-event--border-${item.event.borderStyle ?? "solid"} calendar-event--all-day`}
                style={{ gridColumn: `${item.column + 1} / span ${item.span}`, gridRow: item.row + 1 }}
                {...renderEventAction(item.event)}
                aria-label={`${item.event.title}, all day`}
              >
                <strong>{item.continues ? `· ${item.event.title}` : item.event.title}</strong>
              </button>
            ))}
          </div>

          <div className="calendar-timeline-scroll" ref={scrollerRef}>
            <div className="calendar-timeline-body" ref={timelineRef}>
              <div className="calendar-time-axis">
                {HOURS.map((hour) => (
                  <span className="calendar-hour-label" key={hour} style={{ top: hour * HOUR_PX - 4 }}>
                    {String(hour).padStart(2, "0")}
                  </span>
                ))}
              </div>
              {weekDays.map((day, index) => {
                const segments = rangedEvents
                  .map((event) => timedSegment(event, day.key))
                  .filter((segment): segment is TimedSegment => segment !== null);
                const placed = layoutTimedSegments(segments);
                const now = new Date();
                const showNow = day.isToday;
                return (
                  <div
                    className={day.isToday ? "calendar-day-lane calendar-day-lane--selected" : "calendar-day-lane"}
                    key={day.key + "-lane"}
                    data-date={day.key}
                    style={{ gridColumn: index + 2, gridRow: 1 }}
                    onPointerDown={(pointer) => {
                      if (pointer.target === pointer.currentTarget) beginDrag(pointer, "create", undefined, day.key);
                    }}
                    onDoubleClick={(pointer) => {
                      if (pointer.target !== pointer.currentTarget) return;
                      const slot = pointerSlot(pointer.clientX, pointer.clientY);
                      if (slot) openCreateAt(day.date, clamp(Math.floor(slot.minutes / 30) * 30, 0, 1439), 60);
                    }}
                  >
                    {placed.map((item) => {
                      const event = item.event;
                      const originalDay = eventDay(event);
                      const canDrag = originalDay === day.key;
                      const height = Math.max(18, (item.end - item.start) * PX_PER_MINUTE - 9);
                      return (
                        <button
                          type="button"
                          key={`${event.id}:${day.key}`}
                          tabIndex={0}
                          className={`calendar-event calendar-event--${event.category} calendar-event--border-${event.borderStyle ?? "solid"}${event.kind === "frame" ? " calendar-event--frame" : ""}`}
                          style={{
                            top: item.start * PX_PER_MINUTE + 4,
                            height,
                            left: `calc(4px + ${item.lane} * (100% - 8px) / ${item.lanes})`,
                            width: `calc((100% - 8px) / ${item.lanes})`,
                            visibility: dragPreview?.hideId === event.id ? "hidden" : undefined,
                          }}
                          onPointerDown={canDrag ? (pointer) => beginDrag(pointer, "move", event) : undefined}
                          {...renderEventAction(event)}
                          aria-label={`${event.title}, ${formatEventTime(event)}`}
                        >
                          <span className="calendar-event__grip" />
                          {event.kind === "frame" ? (
                            <span className="calendar-event__label"><small>Frame</small><strong>{event.title}</strong></span>
                          ) : (
                            <><strong>{event.title}</strong><small>{formatEventTime(event)}</small></>
                          )}
                          {canDrag && <span className="calendar-event__resize" onPointerDown={(pointer) => beginDrag(pointer, "resize", event)} />}
                        </button>
                      );
                    })}
                    {dragPreview && dragPreview.date === day.key && (
                      <div className={`calendar-event calendar-event--${dragPreview.category} calendar-event--preview`}
                        style={{ top: dragPreview.start * PX_PER_MINUTE + 4, height: Math.max(18, (dragPreview.end - dragPreview.start) * PX_PER_MINUTE - 9), left: 4, width: "calc(100% - 8px)" }}>
                        <strong>{dragPreview.title}</strong>
                        <small>{formatTimeRange(dateAtMinutes(dragPreview.date, dragPreview.start), dateAtMinutes(dragPreview.date, dragPreview.end))}</small>
                      </div>
                    )}
                    {showNow && <div className="calendar-now-line" style={{ top: (now.getHours() * 60 + now.getMinutes()) * PX_PER_MINUTE }}><i /></div>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="calendar-month-view">
          <div className="calendar-month-head">
            {DAYS.map((day) => <span key={day}>{day}</span>)}
          </div>
          <div className="calendar-month-weeks" style={{ gridTemplateRows: `repeat(${monthRows.length}, minmax(0, 1fr))` }}>
            {monthRows.map((row) => {
              const dates = row.map((cell) => cell.key);
              const rowEvents = rangedEvents.filter((event) => eventLastDay(event) >= dates[0]! && eventDay(event) <= dates[6]!);
              const allDay = layoutAllDay(rowEvents, dates);
              const busy: boolean[][] = dates.map(() => []);
              for (const item of allDay) for (let col = item.column; col < item.column + item.span; col++) busy[col]![item.row] = true;
              const monthTimed: MonthPlacement[] = [];
              dates.forEach((date, column) => {
                const segments = rowEvents
                  .map((event) => timedSegment(event, date))
                  .filter((segment): segment is TimedSegment => segment !== null)
                  .sort((a, b) => a.start - b.start);
                for (const segment of segments) {
                  let slot = 0;
                  while (busy[column]![slot]) slot++;
                  busy[column]![slot] = true;
                  monthTimed.push({ event: segment.event, column, span: 1, row: slot, continues: false, timed: true, start: segment.start });
                }
              });
              return (
                <div className="calendar-month-week" key={dates[0]}>
                  <div className="calendar-month-bg">
                    {row.map((cell) => (
                      <div key={cell.key} className={`${cell.isToday ? "is-today" : ""}${cell.inMonth ? "" : " is-outside"}`} />
                    ))}
                  </div>
                  <div className="calendar-month-items">
                    {row.map((cell, index) => (
                      <button type="button" key={cell.key} className={`calendar-month-date${cell.inMonth ? "" : " is-outside"}`} style={{ gridColumn: index + 1 }} onClick={() => openCreate(dateFromKey(cell.key))}>
                        {cell.day}
                      </button>
                    ))}
                    {[...allDay.map((item) => ({ ...item, timed: false })), ...monthTimed].map((item) => {
                      const event = item.event;
                      const active = event.category === defaultCategory;
                      const start = item.start ?? 0;
                      return (
                        <button
                          type="button"
                          key={`${event.id}:${item.column}:${item.row}`}
                          className={`calendar-month-event calendar-month-event--${event.category} calendar-month-event--border-${event.borderStyle ?? "solid"} ${event.kind === "frame" ? "calendar-month-event--frame" : ""} ${item.timed ? (active ? "calendar-month-event--pill" : "calendar-month-event--dot") : "calendar-month-event--pill"}`}
                          style={{ gridColumn: `${item.column + 1} / span ${item.span}`, gridRow: item.row + 2 }}
                          {...renderEventAction(event)}
                        >
                          {item.timed && !active && <i className={`calendar-dot calendar-dot--${event.category}`} />}
                          {item.timed && <small>{event.kind === "frame" ? "Frame" : timeInputValue(new Date(dateAtMinutes(dates[item.column]!, start)))}</small>}
                          {!item.timed && <small>All day</small>}
                          <span>{item.continues ? `· ${event.title}` : event.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {loading && <div className="calendar-loading">Loading events…</div>}
      {selectedEvent && (
        <div className="calendar-detail-backdrop" onClick={() => setSelectedEvent(null)}>
          <div className="calendar-event-detail" role="dialog" aria-modal="true" aria-label={selectedEvent.title} onClick={(event) => event.stopPropagation()}>
            <button type="button" className="calendar-detail-close" aria-label="Close event details" onClick={() => setSelectedEvent(null)}><X size={17} /></button>
            <span className={`calendar-detail-dot calendar-detail-dot--${selectedEvent.category}`} />
            <span className={`calendar-detail-type calendar-detail-type--${selectedEvent.kind}`}>{titleCase(selectedEvent.kind)}</span>
            <h2>{selectedEvent.title}</h2><p>{selectedEvent.description || selectedEvent.category[0]!.toUpperCase() + selectedEvent.category.slice(1)}</p>
            <span className="calendar-detail-time">{new Intl.DateTimeFormat("en-US", { dateStyle: "full" }).format(new Date(selectedEvent.startsAt))}</span>
            <span className="calendar-detail-time">{formatEventTime(selectedEvent)}</span>
            <div className="calendar-detail-meta">
              {selectedEvent.repeat !== "none" && <span>Repeat: {titleCase(selectedEvent.repeat)}</span>}
              {selectedEvent.alert !== "none" && <span>Alert: {selectedEvent.alert === "at-time" ? "At event time" : `${selectedEvent.alert} before`}</span>}
              {selectedEvent.flagged && <span>Flagged</span>}
              {selectedEvent.priority !== "none" && <span>Priority: {titleCase(selectedEvent.priority)}</span>}
              {selectedEvent.tags.length > 0 && <span>Tags: {selectedEvent.tags.join(", ")}</span>}
              {selectedEvent.location && <span>Location: {selectedEvent.location}</span>}
              {selectedEvent.reminderAt && <span>Reminder: {new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(selectedEvent.reminderAt))}</span>}
            </div>
            <div className="calendar-detail-actions">
              <button type="button" onClick={() => openEdit(selectedEvent)}><Pencil size={14} /> Edit</button>
              <button type="button" className="calendar-delete-button" onClick={() => void handleDelete(selectedEvent)}><Trash2 size={14} /> Delete</button>
            </div>
          </div>
        </div>
      )}

      {draft && (
        <div className="calendar-detail-backdrop" onClick={() => !saving && setDraft(null)}>
          <form className="calendar-event-form" role="dialog" aria-modal="true" aria-label={editingId ? `Edit ${draft.kind}` : `Add ${draft.kind}`} onSubmit={(event) => void handleSave(event)} onClick={(event) => event.stopPropagation()}>
            <div className="calendar-form-heading">
              <h2>{editingId ? `Edit ${draft.kind}` : `New ${draft.kind}`}</h2>
              <button type="button" className="calendar-detail-close" aria-label="Close event form" onClick={() => setDraft(null)}><X size={17} /></button>
            </div>
            <label>Title<input autoFocus required maxLength={200} value={draft.title} onChange={(event) => changeDraft("title", event.target.value)} placeholder={draft.kind === "frame" ? "Frame title" : "Event title"} /></label>
            <label>Type<select name="kind" value={draft.kind} onChange={(event) => { const kind = event.target.value as CalendarItemKind; changeDraft("kind", kind); if (kind === "frame") changeDraft("allDay", false); }}>
              <option value="event">Event</option><option value="frame">Frame</option>
            </select></label>
            <label>Border<select name="borderStyle" value={draft.borderStyle} onChange={(event) => changeDraft("borderStyle", event.target.value as CalendarBorderStyle)}>
              <option value="solid">Solid</option><option value="dashed">Dashed</option>
            </select></label>
            <label>Date<input type="date" required value={draft.date} onChange={(event) => changeDraft("date", event.target.value)} /></label>
            {draft.kind === "event" && <label className="calendar-all-day-toggle"><input type="checkbox" checked={draft.allDay} onChange={(event) => changeDraft("allDay", event.target.checked)} /> All-day event</label>}
            {draft.allDay ? (
              <label>Last day<input type="date" required min={draft.date} value={draft.endDate} onChange={(event) => changeDraft("endDate", event.target.value)} /></label>
            ) : (
              <div className="calendar-form-time-row">
                <label>Starts<input type="time" required value={draft.startTime} onChange={(event) => changeDraft("startTime", event.target.value)} /></label>
                <label>Ends<input type="time" required value={draft.endTime} onChange={(event) => changeDraft("endTime", event.target.value)} /></label>
              </div>
            )}
            <label>Calendar<select value={draft.category} onChange={(event) => changeDraft("category", event.target.value as EventCategory)}>
              <option value="study">Study</option><option value="work">Work</option><option value="game">Game</option>
            </select></label>
            <label>Description<textarea rows={3} maxLength={4000} value={draft.description} onChange={(event) => changeDraft("description", event.target.value)} placeholder="Notes (optional)" /></label>
            <div className="calendar-form-section">
              <div className="calendar-form-meta-grid">
                <label>Repeat<select name="repeat" value={draft.repeat} onChange={(event) => changeDraft("repeat", event.target.value as EventDraft["repeat"])}>
                  <option value="none">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option>
                </select></label>
                <label>Alert<select name="alert" value={draft.alert} onChange={(event) => changeDraft("alert", event.target.value as EventDraft["alert"])}>
                  <option value="none">None</option><option value="at-time">At event time</option><option value="5m">5 minutes before</option><option value="15m">15 minutes before</option><option value="30m">30 minutes before</option><option value="1h">1 hour before</option><option value="1d">1 day before</option>
                </select></label>
                <label>Priority<select name="priority" value={draft.priority} onChange={(event) => changeDraft("priority", event.target.value as EventDraft["priority"])}>
                  <option value="none">None</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
                </select></label>
                <label>Location<input name="location" maxLength={300} value={draft.location} onChange={(event) => changeDraft("location", event.target.value)} placeholder="Add a location" /></label>
              </div>
              <label>Tags<input name="tags" maxLength={500} value={draft.tagsText} onChange={(event) => changeDraft("tagsText", event.target.value)} placeholder="Comma-separated tags" /></label>
              <label className="calendar-all-day-toggle"><input type="checkbox" name="flagged" checked={draft.flagged} onChange={(event) => changeDraft("flagged", event.target.checked)} /> Flag</label>
              <label>Reminder<input name="reminderAt" type="datetime-local" value={draft.reminderAt} onChange={(event) => changeDraft("reminderAt", event.target.value)} /></label>
            </div>
            {error && <div className="calendar-error" role="alert">{error}</div>}
            <div className="calendar-form-actions">
              <button type="button" onClick={() => setDraft(null)} disabled={saving}>Cancel</button>
              <button type="submit" disabled={saving}>{saving ? "Saving…" : editingId ? "Save changes" : `Create ${draft.kind}`}</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

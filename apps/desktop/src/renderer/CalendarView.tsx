import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, MouseEvent as ReactMouseEvent } from "react";
import type { CalendarCategory, CalendarItem } from "../shared/ipc";
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, Clock, Plus, Trash2, X } from "lucide-react";

type Category = CalendarCategory;
type ItemKind = CalendarItem["kind"];

type EventDraft = Omit<CalendarItem, "id" | "reminderAt"> & { reminderAt: string };
type CalendarCell = { date: Date; outside: boolean; key: string };
type CellContextMenu = { x: number; y: number; date: string };

const LEGACY_STORAGE_KEY = "white.calendar.events.v1";
const categoryLabels: Record<Category, string> = { study: "Study", work: "Work", game: "Game" };

const dateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const createId = () => typeof crypto !== "undefined" && "randomUUID" in crypto
  ? crypto.randomUUID()
  : `event-${Date.now()}-${Math.random().toString(16).slice(2)}`;

function loadLegacyEvents(): CalendarItem[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed.flatMap((value): CalendarItem[] => {
      if (!value || typeof value !== "object") return [];
      const item = value as Record<string, unknown>;
      const kind = item.kind === undefined ? "event" : item.kind;
      if (
        typeof item.id !== "string" ||
        typeof item.date !== "string" ||
        !/^\\d{4}-\\d{2}-\\d{2}$/.test(item.date) ||
        typeof item.title !== "string" ||
        typeof item.time !== "string" ||
        !["study", "work", "game"].includes(String(item.category)) ||
        typeof item.allDay !== "boolean" ||
        (kind !== "task" && kind !== "event")
      ) return [];
      return [{
        id: item.id,
        date: item.date,
        endDate: typeof item.endDate === "string" && /^\\d{4}-\\d{2}-\\d{2}$/.test(item.endDate) && item.endDate >= item.date
          ? item.endDate
          : item.date,
        time: item.time,
        title: item.title,
        category: item.category as Category,
        allDay: item.allDay,
        kind,
        completed: typeof item.completed === "boolean" ? item.completed : false,
        reminderAt: typeof item.reminderAt === "string" && !Number.isNaN(Date.parse(item.reminderAt))
          ? item.reminderAt
          : null,
      }];
    });
  } catch {
    return [];
  }
}

function toLocalDateTimeValue(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toReminderIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function dayDifference(from: string, to: string): number {
  const [fromYear, fromMonth, fromDay] = from.split("-").map(Number) as [number, number, number];
  const [toYear, toMonth, toDay] = to.split("-").map(Number) as [number, number, number];
  const fromUtc = Date.UTC(fromYear, fromMonth - 1, fromDay);
  const toUtc = Date.UTC(toYear, toMonth - 1, toDay);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

type WeekEventSpan = {
  event: CalendarItem;
  column: number;
  span: number;
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
};

function layoutWeekEventSpans(week: CalendarCell[], events: CalendarItem[]) {
  const firstDay = week[0]!.key;
  const lastDay = week[6]!.key;
  const candidates = events
    .filter(event => event.kind === "event" && event.endDate > event.date && event.date <= lastDay && event.endDate >= firstDay)
    .map(event => {
      const visibleStart = event.date < firstDay ? firstDay : event.date;
      const visibleEnd = event.endDate > lastDay ? lastDay : event.endDate;
      return {
        event,
        column: dayDifference(firstDay, visibleStart),
        span: dayDifference(visibleStart, visibleEnd) + 1,
        endColumn: dayDifference(firstDay, visibleEnd),
        continuesBefore: event.date < visibleStart,
        continuesAfter: event.endDate > visibleEnd,
      };
    })
    .sort((a, b) => a.column - b.column || b.span - a.span);

  const laneEnds: number[] = [];
  const placements: WeekEventSpan[] = candidates.map(candidate => {
    let lane = laneEnds.findIndex(endColumn => endColumn < candidate.column);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(-1);
    }
    laneEnds[lane] = candidate.endColumn;
    return {
      event: candidate.event,
      column: candidate.column,
      span: candidate.span,
      lane,
      continuesBefore: candidate.continuesBefore,
      continuesAfter: candidate.continuesAfter,
    };
  });

  return { placements, laneCount: laneEnds.length };
}

const monthLabel = (date: Date) => `${date.toLocaleDateString("en-US", { month: "long" })}, ${date.getFullYear()}`;

export function CalendarView() {
  const [month, setMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [events, setEvents] = useState<CalendarItem[]>([]);
  const [persistenceStatus, setPersistenceStatus] = useState<"loading" | "ready" | "error">("loading");
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const saveSequence = useRef(0);
  const [activeCategories, setActiveCategories] = useState<Category[]>(["study", "work", "game"]);
  const [defaultCategory, setDefaultCategory] = useState<Category>("study");
  const [showCalendarMenu, setShowCalendarMenu] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [cellContextMenu, setCellContextMenu] = useState<CellContextMenu | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EventDraft>(() => {
    const today = dateKey(new Date());
    return {
      date: today,
      endDate: today,
      time: "09:00",
      title: "",
      category: "study",
      allDay: false,
      kind: "event",
      completed: false,
      reminderAt: "",
    };
  });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const storedEvents = await window.kos.calendar.load();
        let nextEvents = storedEvents;
        // One-time migration from the previous renderer-local calendar store.
        // The legacy key is removed only after the encrypted DB confirms its save.
        if (storedEvents.length === 0) {
          const legacyEvents = loadLegacyEvents();
          if (legacyEvents.length > 0) {
            await window.kos.calendar.save(legacyEvents);
            window.localStorage.removeItem(LEGACY_STORAGE_KEY);
            nextEvents = legacyEvents;
          }
        }
        if (cancelled) return;
        setEvents(nextEvents);
        setPersistenceStatus("ready");
      } catch (error) {
        if (cancelled) return;
        setPersistenceError(error instanceof Error ? error.message : "The calendar could not be loaded.");
        setPersistenceStatus("error");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (persistenceStatus !== "ready") return;
    const sequence = ++saveSequence.current;
    setSaveStatus("saving");
    void window.kos.calendar.save(events).then(() => {
      if (sequence !== saveSequence.current) return;
      setSaveStatus("saved");
      setPersistenceError(null);
    }).catch((error: unknown) => {
      if (sequence !== saveSequence.current) return;
      setSaveStatus("error");
      setPersistenceError(error instanceof Error ? error.message : "The calendar could not be saved.");
    });
  }, [events, persistenceStatus]);

  useEffect(() => {
    if (!cellContextMenu) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!contextMenuRef.current?.contains(event.target as Node)) {
        setCellContextMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCellContextMenu(null);
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [cellContextMenu]);

  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const firstDay = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const cells = useMemo<CalendarCell[]>(() => Array.from({ length: 42 }, (_, index) => {
    const date = new Date(year, monthIndex, index - firstDay + 1);
    return { date, outside: date.getMonth() !== monthIndex, key: dateKey(date) };
  }), [year, monthIndex, firstDay]);
  const weeks = useMemo(() => Array.from({ length: 6 }, (_, index) => cells.slice(index * 7, index * 7 + 7)), [cells]);

  const visibleEvents = useMemo(() => events.filter(event =>
    activeCategories.includes(event.category)
  ), [events, activeCategories]);

  const openNewEvent = (date = new Date(year, monthIndex, 1)) => {
    if (persistenceStatus !== "ready") return;
    setEditingId(null);
    setDraft({ date: dateKey(date), endDate: dateKey(date), time: "09:00", title: "", category: defaultCategory, allDay: false, kind: "event", completed: false, reminderAt: "" });
    setEditorOpen(true);
  };

  const openEditEvent = (event: CalendarItem) => {
    if (persistenceStatus !== "ready") return;
    setEditingId(event.id);
    setDraft({ date: event.date, endDate: event.endDate, time: event.time, title: event.title, category: event.category, allDay: event.allDay, kind: event.kind, completed: event.completed, reminderAt: toLocalDateTimeValue(event.reminderAt) });
    setEditorOpen(true);
  };

  const saveEvent = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (persistenceStatus !== "ready") return;
    const title = draft.title.trim();
    const endDate = draft.kind === "event" ? draft.endDate : draft.date;
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < draft.date) return;
    const reminderAt = toReminderIso(draft.reminderAt);
    if (editingId) {
      setEvents(all => all.map(event => event.id === editingId ? { ...draft, reminderAt, endDate, title, id: editingId, time: draft.allDay ? "" : draft.time } : event));
    } else {
      setEvents(all => [...all, { ...draft, reminderAt, endDate, title, id: createId(), time: draft.allDay ? "" : draft.time }]);
    }
    setMonth(new Date(Number(draft.date.slice(0, 4)), Number(draft.date.slice(5, 7)) - 1, 1));
    setEditorOpen(false);
  };

  const deleteEvent = () => {
    if (persistenceStatus !== "ready" || !editingId) return;
    setEvents(all => all.filter(event => event.id !== editingId));
    setEditorOpen(false);
  };

  const toggleTaskCompletion = (taskId: string) => {
    if (persistenceStatus !== "ready") return;
    setEvents(current => current.map(item =>
      item.id === taskId && item.kind === "task"
        ? { ...item, completed: !item.completed }
        : item
    ));
  };

  const toggleCategory = (category: Category) => {
    setActiveCategories(current => current.includes(category)
      ? current.filter(item => item !== category)
      : [...current, category]);
  };

  const chooseCalendar = (category: Category) => {
    setDefaultCategory(category);
    setActiveCategories(current => current.includes(category) ? current : [...current, category]);
    setShowCalendarMenu(false);
  };

  const monthStart = dateKey(new Date(year, monthIndex, 1));
  const monthEnd = dateKey(new Date(year, monthIndex + 1, 0));
  const monthItems = events.filter(item => item.date <= monthEnd && item.endDate >= monthStart);
  const eventCount = monthItems.filter(item => item.kind === "event").length;
  const taskCount = monthItems.filter(item => item.kind === "task").length;

  return <div className="calendar-main calendar-main--embedded" data-persistence-state={persistenceStatus} data-save-status={saveStatus}>
        {persistenceStatus === "loading" && <p className="calendar-persistence-message" role="status">Loading calendar…</p>}
        {persistenceError && <p className="calendar-persistence-message" role="alert">{persistenceError}</p>}
        <div className="calendar-crumb">
          <div className="breadcrumb calendar-breadcrumb">
            <button type="button" className="icon-btn breadcrumb__nav" aria-label="Back"><ArrowLeft size={19} /></button>
            <button type="button" className="icon-btn breadcrumb__nav" aria-label="Forward"><ArrowRight size={19} /></button>
            <div className="breadcrumb__path" aria-label="Calendar location">
              <span className="breadcrumb__crumb">Calendar</span>
              <span className="breadcrumb__sep"><ChevronRight size={20} /></span>
              <span className="breadcrumb__crumb">Work</span>
              <span className="breadcrumb__sep"><ChevronRight size={20} /></span>
              <span className="breadcrumb__crumb">Month View</span>
            </div>
          </div>
          <div className="calendar-crumb__month-controls">
            <button
              type="button"
              className="calendar-month-step"
              aria-label="Previous month"
              onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}
            >
              <ChevronLeft />
            </button>
            <button
              type="button"
              className="calendar-crumb__today"
              onClick={() => {
                const today = new Date();
                setMonth(new Date(today.getFullYear(), today.getMonth(), 1));
              }}
            >
              Today
            </button>
            <button
              type="button"
              className="calendar-month-step"
              aria-label="Next month"
              onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
        <div className="calendar-heading">
          <h1>{monthLabel(month)}</h1>
          <div className="calendar-meta"><span>{eventCount} event{eventCount === 1 ? "" : "s"}</span><i/><span>{taskCount} Tasks</span><i/>
            {(Object.keys(categoryLabels) as Category[]).map(category => <button key={category} className={"calendar-legend" + (activeCategories.includes(category) ? "" : " is-muted")} onClick={() => toggleCategory(category)} aria-pressed={activeCategories.includes(category)}><b className={category}/>{categoryLabels[category]}</button>)}
            <div className="calendar-add-wrap">
              <button className="calendar-add" aria-expanded={showCalendarMenu} onClick={() => setShowCalendarMenu(value => !value)}><Plus/> Add Calendar</button>
              {showCalendarMenu && <div className="calendar-add-menu" role="menu" aria-label="Choose a calendar">
                <strong>Choose a calendar</strong>
                {(Object.keys(categoryLabels) as Category[]).map(category => (
                  <button type="button" role="menuitem" key={category} onClick={() => chooseCalendar(category)}>
                    <b className={category}/><span>{categoryLabels[category]}</span><small>{defaultCategory === category ? "Default" : "Use for new events"}</small>
                  </button>
                ))}
              </div>}
            </div>
          </div>
        </div>
        <section className="month-grid" aria-label="Calendar month view">
          <div className="month-weekdays">
            {["MON","TUE","WED","THU","FRI","SAT","SUN"].map(day => <div className="month-weekday" key={day}>{day}</div>)}
          </div>
          {weeks.map(week => {
            const spanLayout = layoutWeekEventSpans(week, visibleEvents);
            return (
              <div className="month-week" key={week[0]!.key}>
                {week.map(cell => {
                  const dayEvents = visibleEvents
                    .filter(event => event.date === cell.key && !(event.kind === "event" && event.endDate > event.date))
                    .sort((a, b) => Number(a.allDay) === Number(b.allDay) ? a.time.localeCompare(b.time) : Number(b.allDay) - Number(a.allDay));
                  const isToday = cell.key === dateKey(new Date());
                  return (
                    <div
                      className={"month-cell" + (cell.outside ? " month-cell--outside" : "") + (isToday ? " month-cell--today" : "")}
                      key={cell.key}
                      onDoubleClick={() => openNewEvent(cell.date)}
                      onContextMenu={(event: ReactMouseEvent<HTMLDivElement>) => {
                        event.preventDefault();
                        setCellContextMenu({
                          x: Math.max(8, Math.min(event.clientX, window.innerWidth - 184)),
                          y: Math.max(8, Math.min(event.clientY, window.innerHeight - 80)),
                          date: cell.key,
                        });
                      }}
                    >
                      <button className="month-date" onClick={() => openNewEvent(cell.date)} aria-label={`Add event on ${cell.key}`}>{cell.date.getDate()}</button>
                      <div className="month-events" style={{ marginTop: spanLayout.laneCount ? `${spanLayout.laneCount * 23}px` : undefined }}>
                        {dayEvents.map(event => (
                          event.kind === "task" ? (
                            <div
                              className={"month-event month-event--task month-event--" + event.category + (event.completed ? " is-completed" : "")}
                              key={event.id}
                            >
                              <button
                                type="button"
                                className="task-checkbox"
                                aria-label={event.completed ? `Mark ${event.title} as not done` : `Mark ${event.title} as done`}
                                aria-pressed={event.completed}
                                title={event.completed ? "Mark as not done" : "Mark as done"}
                                onClick={() => toggleTaskCompletion(event.id)}
                              >
                                {event.completed ? <Check size={10} strokeWidth={2.5} /> : <span className={"task-checkbox__dot task-checkbox__dot--" + event.category} />}
                              </button>
                              <button
                                type="button"
                                className="month-event__edit"
                                onClick={() => openEditEvent(event)}
                                title={event.title}
                              >
                                <span className="month-event__time">{event.allDay ? "All day" : event.time}</span>
                                <span className="month-event__title">{event.title}</span>
                                {event.reminderAt && <Clock className="calendar-reminder-clock" size={15} aria-label="Reminder set" />}
                              </button>
                            </div>
                          ) : (
                            <button
                              className={"month-event month-event--event month-event--" + event.category}
                              key={event.id}
                              onClick={() => openEditEvent(event)}
                              title={event.title}
                            >
                              <span className="month-event__time">{event.allDay ? "All day" : event.time}</span>
                              <span className="month-event__title">{event.title}</span>
                              {event.reminderAt && <Clock className="calendar-reminder-clock" size={15} aria-label="Reminder set" />}
                            </button>
                          )
                        ))}
                      </div>
                    </div>
                  );
                })}
                {spanLayout.placements.map(segment => (
                  <button
                    type="button"
                    key={segment.event.id + ":" + week[0]!.key}
                    className={"month-span-event month-span-event--" + segment.event.category + (segment.continuesBefore ? " continues-before" : "") + (segment.continuesAfter ? " continues-after" : "")}
                    style={{
                      left: `calc(${segment.column} * 100% / 7 + 3px)`,
                      width: `calc(${segment.span} * 100% / 7 - 6px)`,
                      top: `calc(34px + ${segment.lane} * 23px)`,
                    }}
                    onClick={() => openEditEvent(segment.event)}
                    onContextMenu={(event: ReactMouseEvent<HTMLButtonElement>) => {
                      event.preventDefault();
                      const bounds = event.currentTarget.getBoundingClientRect();
                      const offset = Math.max(0, Math.min(segment.span - 1, Math.floor(((event.clientX - bounds.left) / bounds.width) * segment.span)));
                      const targetDate = week[segment.column + offset]?.key ?? segment.event.date;
                      setCellContextMenu({
                        x: Math.max(8, Math.min(event.clientX, window.innerWidth - 184)),
                        y: Math.max(8, Math.min(event.clientY, window.innerHeight - 80)),
                        date: targetDate,
                      });
                    }}
                    title={segment.event.title}
                    aria-label={`${segment.event.title}, ${segment.event.date} to ${segment.event.endDate}`}
                  >
                    {!segment.continuesBefore && <span className="month-event__time">{segment.event.allDay ? "All day" : segment.event.time}</span>}
                    <span className="month-event__title">{segment.continuesBefore ? "· " : ""}{segment.event.title}</span>
                    {segment.event.reminderAt && <Clock className="calendar-reminder-clock" size={15} aria-label="Reminder set" />}
                  </button>
                ))}
              </div>
            );
          })}
        </section>
        {cellContextMenu && (
          <div
            ref={contextMenuRef}
            className="calendar-cell-context-menu"
            role="menu"
            aria-label={`Create item for ${cellContextMenu.date}`}
            style={{ left: cellContextMenu.x, top: cellContextMenu.y }}
          >
            <span className="calendar-cell-context-menu__label">{cellContextMenu.date}</span>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const [year, month, day] = cellContextMenu.date.split("-").map(Number) as [number, number, number];
                openNewEvent(new Date(year, month - 1, day));
                setCellContextMenu(null);
              }}
            >
              <Plus size={14} />
              <span>New event</span>
            </button>
          </div>
        )}
    {editorOpen && <div className="calendar-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setEditorOpen(false); }}>
      <form className="calendar-event-editor" onSubmit={saveEvent}>
        <div className="calendar-editor-header"><h2>{editingId ? "Edit " + draft.kind : "New " + draft.kind}</h2><button type="button" aria-label="Close" onClick={() => setEditorOpen(false)}><X/></button></div>
        <label className="calendar-field"><span>Type</span><select value={draft.kind} onChange={event => setDraft(current => { const kind = event.target.value as ItemKind; return { ...current, kind, endDate: kind === "task" ? current.date : current.endDate }; })}><option value="event">Event</option><option value="task">Task</option></select></label>
        <label className="calendar-field"><span>Title</span><input autoFocus required maxLength={120} value={draft.title} onChange={event => setDraft(current => ({ ...current, title: event.target.value }))} placeholder="What are you planning?"/></label>
        <div className="calendar-editor-row"><label className="calendar-field"><span>Date</span><input type="date" required value={draft.date} onChange={event => setDraft(current => ({ ...current, date: event.target.value, endDate: current.kind === "event" && current.endDate < event.target.value ? event.target.value : current.endDate }))}/></label>
          <label className="calendar-field"><span>Time</span><input type="time" disabled={draft.allDay} value={draft.time} onChange={event => setDraft(current => ({ ...current, time: event.target.value }))}/></label></div>
        {draft.kind === "event" && <label className="calendar-field"><span>End date</span><input type="date" required min={draft.date} value={draft.endDate} onChange={event => setDraft(current => ({ ...current, endDate: event.target.value }))}/></label>}
        <label className="calendar-field"><span>Reminder</span><input type="datetime-local" value={draft.reminderAt} onChange={event => setDraft(current => ({ ...current, reminderAt: event.target.value }))}/></label>
        <label className="calendar-field"><span>Calendar</span><select value={draft.category} onChange={event => setDraft(current => ({ ...current, category: event.target.value as Category }))}><option value="study">Study</option><option value="work">Work</option><option value="game">Game</option></select></label>
        <label className="calendar-all-day"><input type="checkbox" checked={draft.allDay} onChange={event => setDraft(current => ({ ...current, allDay: event.target.checked }))}/> All day</label>
        <div className="calendar-editor-actions">{editingId && <button type="button" className="calendar-delete" onClick={deleteEvent}><Trash2/> Delete</button>}<span/><button type="button" className="calendar-cancel" onClick={() => setEditorOpen(false)}>Cancel</button><button type="submit" className="calendar-save">Save event</button></div>
      </form>
    </div>}
  </div>;
}

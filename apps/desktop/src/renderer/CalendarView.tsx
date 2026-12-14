import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, CircleHelp, MoreVertical, PanelLeft, PanelRight, Plus, Search, Settings, SlidersHorizontal, Trash2, X } from "lucide-react";
import { Glyph } from "./components/Glyph";

type Category = "study" | "work" | "game";
type CalendarEvent = {
  id: string;
  date: string;
  time: string;
  title: string;
  category: Category;
  allDay: boolean;
};

type EventDraft = Omit<CalendarEvent, "id">;
type CalendarCell = { date: Date; outside: boolean; key: string };

const STORAGE_KEY = "white.calendar.events.v1";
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

const seedEvents: CalendarEvent[] = [
  ["2026-03-01", "14:00", "Design review", "study", false],
  ["2026-03-02", "09:30", "Planning", "work", false],
  ["2026-03-02", "14:00", "Research", "game", false],
  ["2026-03-03", "11:00", "Project work", "game", false],
  ["2026-03-03", "15:00", "Client call", "work", false],
  ["2026-03-04", "10:00", "Breakfast", "study", false],
  ["2026-03-05", "17:00", "Reading", "game", false],
  ["2026-03-05", "16:00", "Weekly review", "study", false],
  ["2026-03-06", "10:00", "Breakfast", "study", false],
  ["2026-03-06", "12:00", "Gaming", "game", false],
  ["2026-03-07", "", "Studio", "study", true],
  ["2026-03-08", "", "Studio · cont.", "study", true],
  ["2026-03-08", "10:00", "Meeting", "work", false],
  ["2026-03-09", "", "Studio · cont.", "study", true],
  ["2026-03-09", "09:30", "Planning", "work", false],
  ["2026-03-10", "11:00", "Project work", "game", false],
  ["2026-03-10", "13:00", "Workshop", "work", false],
  ["2026-03-12", "15:00", "Design critique", "study", false],
  ["2026-03-13", "09:00", "Focus time", "game", false],
  ["2026-03-13", "18:00", "Gaming", "game", false],
  ["2026-03-14", "10:00", "Team sync", "work", false],
  ["2026-03-15", "14:00", "Design review", "study", false],
  ["2026-03-16", "09:30", "Planning", "work", false],
  ["2026-03-16", "10:30", "Sprint planning", "work", false],
  ["2026-03-17", "11:00", "Project work", "game", false],
  ["2026-03-17", "14:00", "Prototyping", "game", false],
  ["2026-03-18", "10:00", "Breakfast", "study", false],
  ["2026-03-19", "", "Studio", "study", true],
  ["2026-03-19", "12:30", "Team lunch", "work", false],
  ["2026-03-22", "14:00", "Design review", "study", false],
  ["2026-03-23", "09:30", "Planning", "work", false],
  ["2026-03-23", "13:00", "User interviews", "study", false],
  ["2026-03-24", "11:00", "Project work", "game", false],
  ["2026-03-25", "10:00", "Breakfast", "study", false],
  ["2026-03-25", "15:00", "Product demo", "work", false],
  ["2026-03-26", "17:00", "Reading", "game", false],
  ["2026-03-27", "09:00", "Focus time", "game", false],
  ["2026-03-27", "18:00", "Gaming", "game", false],
  ["2026-03-28", "10:00", "Team sync", "work", false],
  ["2026-03-29", "14:00", "Design review", "study", false],
  ["2026-03-30", "09:30", "Planning", "work", false],
  ["2026-03-30", "16:00", "Monthly review", "study", false],
  ["2026-03-31", "11:00", "Project work", "game", false],
].map(([date, time, title, category, allDay]) => ({
  id: createId(),
  date: date as string,
  time: time as string,
  title: title as string,
  category: category as Category,
  allDay: allDay as boolean,
}));

function loadEvents(): CalendarEvent[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return seedEvents;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return seedEvents;
    return parsed.filter((item): item is CalendarEvent =>
      item && typeof item.id === "string" &&
      typeof item.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.date) &&
      typeof item.title === "string" && typeof item.time === "string" &&
      ["study", "work", "game"].includes(item.category) &&
      typeof item.allDay === "boolean"
    );
  } catch {
    return seedEvents;
  }
}

const monthLabel = (date: Date) => date.toLocaleDateString("en-US", { month: "long", year: "numeric" });

export function CalendarView({ onCalendarClick }: { onCalendarClick?: () => void }) {
  const [month, setMonth] = useState(() => new Date(2026, 2, 1));
  const [events, setEvents] = useState<CalendarEvent[]>(loadEvents);
  const [activeCategories, setActiveCategories] = useState<Category[]>(["study", "work", "game"]);
  const [search, setSearch] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EventDraft>({
    date: dateKey(new Date(2026, 2, 1)),
    time: "09:00",
    title: "",
    category: "work",
    allDay: false,
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
    } catch {
      // The calendar remains usable for this session if storage is unavailable.
    }
  }, [events]);

  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const firstDay = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const cells = useMemo<CalendarCell[]>(() => Array.from({ length: 42 }, (_, index) => {
    const date = new Date(year, monthIndex, index - firstDay + 1);
    return { date, outside: date.getMonth() !== monthIndex, key: dateKey(date) };
  }), [year, monthIndex, firstDay]);

  const visibleEvents = useMemo(() => events.filter(event =>
    activeCategories.includes(event.category) &&
    event.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  ), [events, activeCategories, search]);

  const openNewEvent = (date = new Date(year, monthIndex, 1)) => {
    setEditingId(null);
    setDraft({ date: dateKey(date), time: "09:00", title: "", category: "work", allDay: false });
    setEditorOpen(true);
  };

  const openEditEvent = (event: CalendarEvent) => {
    setEditingId(event.id);
    setDraft({ date: event.date, time: event.time, title: event.title, category: event.category, allDay: event.allDay });
    setEditorOpen(true);
  };

  const saveEvent = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = draft.title.trim();
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) return;
    if (editingId) {
      setEvents(all => all.map(event => event.id === editingId ? { ...draft, title, id: editingId, time: draft.allDay ? "" : draft.time } : event));
    } else {
      setEvents(all => [...all, { ...draft, title, id: createId(), time: draft.allDay ? "" : draft.time }]);
    }
    setMonth(new Date(Number(draft.date.slice(0, 4)), Number(draft.date.slice(5, 7)) - 1, 1));
    setEditorOpen(false);
  };

  const deleteEvent = () => {
    if (!editingId) return;
    setEvents(all => all.filter(event => event.id !== editingId));
    setEditorOpen(false);
  };

  const toggleCategory = (category: Category) => {
    setActiveCategories(current => current.includes(category)
      ? current.filter(item => item !== category)
      : [...current, category]);
  };

  const eventCount = events.filter(event => event.date.startsWith(`${year}-${String(monthIndex + 1).padStart(2, "0")}-`)).length;

  return <div className="calendar-shell">
    <header className="calendar-topbar">
      <div className="calendar-topbar__left"><button aria-label="Toggle sidebar"><Glyph icon={PanelLeft}/></button><button aria-label="Search"><Glyph icon={Search}/></button></div>
      <div className="calendar-topbar__right"><button aria-label="Calendar options"><Glyph icon={CalendarDays}/></button><button aria-label="Toggle right sidebar"><Glyph icon={PanelRight}/></button></div>
    </header>
    <div className="calendar-workspace">
      <aside className="calendar-rail"><div className="calendar-rail__spacer"/><button aria-label="Customize"><Glyph icon={SlidersHorizontal}/></button><button className="is-active" aria-label="Calendar" aria-current="page" onClick={onCalendarClick}><Glyph icon={CalendarDays}/></button><button aria-label="Help"><Glyph icon={CircleHelp}/></button><button aria-label="Settings"><Glyph icon={Settings}/></button></aside>
      <main className="calendar-main">
        <div className="calendar-crumb"><button aria-label="Previous month" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}><ChevronLeft/></button><button aria-label="Next month" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}><ChevronRight/></button><span>Calendar</span><ChevronRight/><span>Work</span><ChevronRight/><span>Month View</span><div className="calendar-crumb__spacer"/><button onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Today</button><button aria-label="More"><MoreVertical/></button></div>
        <div className="calendar-heading">
          <div className="calendar-heading__row"><h1>{monthLabel(month)}</h1><div className="calendar-month-nav"><button aria-label="Previous month" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}><ChevronLeft/></button><button onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Today</button><button aria-label="Next month" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}><ChevronRight/></button></div></div>
          <div className="calendar-meta"><span>{eventCount} event{eventCount === 1 ? "" : "s"}</span><i/><span>4 Tasks</span><i/>
            {(Object.keys(categoryLabels) as Category[]).map(category => <button key={category} className={"calendar-legend" + (activeCategories.includes(category) ? "" : " is-muted")} onClick={() => toggleCategory(category)} aria-pressed={activeCategories.includes(category)}><b className={category}/>{categoryLabels[category]}</button>)}
            <button className="calendar-add" onClick={() => openNewEvent()}><Plus/> Add event</button>
          </div>
        </div>
        <div className="calendar-toolbar"><label className="calendar-search"><Search/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search events…" aria-label="Search events"/>{search && <button aria-label="Clear search" onClick={() => setSearch("")}><X/></button>}</label><button className="calendar-create" onClick={() => openNewEvent()}><Plus/> New event</button></div>
        <section className="month-grid" aria-label="Calendar month view">
          {["MON","TUE","WED","THU","FRI","SAT","SUN"].map(day => <div className="month-weekday" key={day}>{day}</div>)}
          {cells.map(cell => {
            const dayEvents = visibleEvents.filter(event => event.date === cell.key).sort((a, b) => Number(a.allDay) === Number(b.allDay) ? a.time.localeCompare(b.time) : Number(b.allDay) - Number(a.allDay));
            const isToday = cell.key === dateKey(new Date());
            return <div className={"month-cell" + (cell.outside ? " month-cell--outside" : "") + (isToday ? " month-cell--today" : "")} key={cell.key} onDoubleClick={() => openNewEvent(cell.date)}>
              <button className="month-date" onClick={() => openNewEvent(cell.date)} aria-label={`Add event on ${cell.key}`}>{cell.date.getDate()}</button>
              <div className="month-events">{dayEvents.map(event => <button className={"month-event month-event--" + event.category} key={event.id} onClick={() => openEditEvent(event)} title={event.title}>{event.category !== "study" && <span className="event-dot"/>}<span className="month-event__time">{event.allDay ? "All day" : event.time}</span><span className="month-event__title">{event.title}</span></button>)}</div>
            </div>;
          })}
        </section>
      </main>
      <aside className="calendar-right-rail"><button aria-label="More options"><Glyph icon={MoreVertical}/></button><div/><button aria-label="New event" onClick={() => openNewEvent()}><Glyph icon={Plus}/></button></aside>
    </div>

    {editorOpen && <div className="calendar-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setEditorOpen(false); }}>
      <form className="calendar-event-editor" onSubmit={saveEvent}>
        <div className="calendar-editor-header"><h2>{editingId ? "Edit event" : "New event"}</h2><button type="button" aria-label="Close" onClick={() => setEditorOpen(false)}><X/></button></div>
        <label className="calendar-field"><span>Title</span><input autoFocus required maxLength={120} value={draft.title} onChange={event => setDraft(current => ({ ...current, title: event.target.value }))} placeholder="What are you planning?"/></label>
        <div className="calendar-editor-row"><label className="calendar-field"><span>Date</span><input type="date" required value={draft.date} onChange={event => setDraft(current => ({ ...current, date: event.target.value }))}/></label>
          <label className="calendar-field"><span>Time</span><input type="time" disabled={draft.allDay} value={draft.time} onChange={event => setDraft(current => ({ ...current, time: event.target.value }))}/></label></div>
        <label className="calendar-field"><span>Calendar</span><select value={draft.category} onChange={event => setDraft(current => ({ ...current, category: event.target.value as Category }))}><option value="study">Study</option><option value="work">Work</option><option value="game">Game</option></select></label>
        <label className="calendar-all-day"><input type="checkbox" checked={draft.allDay} onChange={event => setDraft(current => ({ ...current, allDay: event.target.checked }))}/> All day</label>
        <div className="calendar-editor-actions">{editingId && <button type="button" className="calendar-delete" onClick={deleteEvent}><Trash2/> Delete</button>}<span/><button type="button" className="calendar-cancel" onClick={() => setEditorOpen(false)}>Cancel</button><button type="submit" className="calendar-save">Save event</button></div>
      </form>
    </div>}
  </div>;
}

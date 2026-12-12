import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, MoreVertical, Plus, Search, PanelLeft, PanelRight, SlidersHorizontal, CalendarDays, CircleHelp, Settings } from "lucide-react";
import { Glyph } from "./components/Glyph";

type CalendarEvent = { day: number; time?: string; title: string; category: "study" | "work" | "game"; span?: number; allDay?: boolean };

const seedEvents: CalendarEvent[] = [
  { day: 1, time: "14:00", title: "Design review", category: "study" },
  { day: 2, time: "09:30", title: "Planning", category: "work" },
  { day: 2, time: "14:00", title: "Research", category: "game" },
  { day: 3, time: "11:00", title: "Project work", category: "game" },
  { day: 3, time: "15:00", title: "Client call", category: "work" },
  { day: 4, time: "10:00", title: "Breakfast", category: "study" },
  { day: 5, time: "17:00", title: "Reading", category: "game" },
  { day: 5, time: "16:00", title: "Weekly review", category: "study" },
  { day: 6, time: "10:00", title: "Breakfast", category: "study" },
  { day: 6, time: "12:00", title: "Gaming", category: "game" },
  { day: 7, title: "Studio", category: "study", allDay: true },
  { day: 8, title: "Studio · cont.", category: "study", allDay: true },
  { day: 8, time: "10:00", title: "Meeting", category: "work" },
  { day: 9, title: "Studio · cont.", category: "study", allDay: true },
  { day: 9, time: "09:30", title: "Planning", category: "work" },
  { day: 10, time: "11:00", title: "Project work", category: "game" },
  { day: 10, time: "13:00", title: "Workshop", category: "work" },
  { day: 12, time: "15:00", title: "Design critique", category: "study" },
  { day: 13, time: "09:00", title: "Focus time", category: "game" },
  { day: 13, time: "18:00", title: "Gaming", category: "game" },
  { day: 14, time: "10:00", title: "Team sync", category: "work" },
  { day: 15, time: "14:00", title: "Design review", category: "study" },
  { day: 16, time: "09:30", title: "Planning", category: "work" },
  { day: 16, time: "10:30", title: "Sprint planning", category: "work" },
  { day: 17, time: "11:00", title: "Project work", category: "game" },
  { day: 17, time: "14:00", title: "Prototyping", category: "game" },
  { day: 18, time: "10:00", title: "Breakfast", category: "study" },
  { day: 19, title: "Studio", category: "study", allDay: true, span: 3 },
  { day: 19, time: "12:30", title: "Team lunch", category: "work" },
  { day: 22, time: "14:00", title: "Design review", category: "study" },
  { day: 23, time: "09:30", title: "Planning", category: "work" },
  { day: 23, time: "13:00", title: "User interviews", category: "study" },
  { day: 24, time: "11:00", title: "Project work", category: "game" },
  { day: 25, time: "10:00", title: "Breakfast", category: "study" },
  { day: 25, time: "15:00", title: "Product demo", category: "work" },
  { day: 26, time: "17:00", title: "Reading", category: "game" },
  { day: 27, time: "09:00", title: "Focus time", category: "game" },
  { day: 27, time: "18:00", title: "Gaming", category: "game" },
  { day: 28, time: "10:00", title: "Team sync", category: "work" },
  { day: 29, time: "14:00", title: "Design review", category: "study" },
  { day: 30, time: "09:30", title: "Planning", category: "work" },
  { day: 30, time: "16:00", title: "Monthly review", category: "study" },
  { day: 31, time: "11:00", title: "Project work", category: "game" },
];

const monthLabel = (date: Date) => date.toLocaleDateString("en-US", { month: "long", year: "numeric" });

export function CalendarView() {
  const [month, setMonth] = useState(() => new Date(2026, 2, 1));
  const [showAdd, setShowAdd] = useState(false);
  const [events, setEvents] = useState<CalendarEvent[]>(seedEvents);
  const [draft, setDraft] = useState("");
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const days = new Date(year, monthIndex + 1, 0).getDate();
  const firstDay = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const previousDays = new Date(year, monthIndex, 0).getDate();
  const cells = useMemo(() => Array.from({ length: 42 }, (_, i) => {
    const n = i - firstDay + 1;
    return n < 1 ? { day: previousDays + n, outside: true, key: "p" + n } :
      n > days ? { day: n - days, outside: true, key: "n" + n } :
      { day: n, outside: false, key: "c" + n };
  }), [days, firstDay, previousDays]);
  const count = events.length + (monthIndex === 2 && year === 2026 ? 4 : 0);
  const addEvent = () => {
    if (!draft.trim()) return;
    setEvents((all) => [...all, { day: 1, time: "09:00", title: draft.trim(), category: "work" }]);
    setDraft("");
    setShowAdd(false);
  };

  return <div className="calendar-shell">
    <header className="calendar-topbar">
      <div className="calendar-topbar__left"><button aria-label="Toggle sidebar"><Glyph icon={PanelLeft}/></button><button aria-label="Search"><Glyph icon={Search}/></button></div>
      <div className="calendar-topbar__right"><button aria-label="Calendar options"><Glyph icon={CalendarDays}/></button><button aria-label="Toggle right sidebar"><Glyph icon={PanelRight}/></button></div>
    </header>
    <div className="calendar-workspace">
      <aside className="calendar-rail"><div className="calendar-rail__spacer"/><button aria-label="Customize"><Glyph icon={SlidersHorizontal}/></button><button className="is-active" aria-label="Calendar"><Glyph icon={CalendarDays}/></button><button aria-label="Help"><Glyph icon={CircleHelp}/></button><button aria-label="Settings"><Glyph icon={Settings}/></button></aside>
      <main className="calendar-main">
        <div className="calendar-crumb"><button aria-label="Previous page"><ChevronLeft/></button><button aria-label="Next page"><ChevronRight/></button><span>Calendar</span><ChevronRight/><span>Work</span><ChevronRight/><span>Month View</span><div className="calendar-crumb__spacer"/><button onClick={() => setMonth(new Date())}>Today</button><button aria-label="More"><MoreVertical/></button></div>
        <div className="calendar-heading"><div className="calendar-heading__row"><h1>{monthLabel(month)}</h1><div className="calendar-month-nav"><button aria-label="Previous month" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}><ChevronLeft/></button><button onClick={() => setMonth(new Date())}>Today</button><button aria-label="Next month" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}><ChevronRight/></button></div></div><div className="calendar-meta"><span>{count} event{count === 1 ? "" : "s"}</span><i/><span>4 Tasks</span><i/><span className="calendar-legend"><b className="study"/>Study</span><span className="calendar-legend"><b className="work"/>Work</span><span className="calendar-legend"><b className="game"/>Game</span><button className="calendar-add" onClick={() => setShowAdd(v => !v)}><Plus/> Add Calendar</button></div></div>
        {showAdd && <form className="calendar-add-form" onSubmit={(e) => { e.preventDefault(); addEvent(); }}><input value={draft} onChange={e => setDraft(e.target.value)} placeholder="New event title" autoFocus/><button type="submit">Add event</button></form>}
        <section className="month-grid" aria-label="Calendar month view">
          {["MON","TUE","WED","THU","FRI","SAT","SUN"].map(day => <div className="month-weekday" key={day}>{day}</div>)}
          {cells.map((cell, index) => {
            const dayEvents = cell.outside ? [] : events.filter(event => event.day === cell.day);
            return <div className={"month-cell" + (cell.outside ? " month-cell--outside" : "")} key={cell.key}>
              <span className="month-date">{cell.day}</span>
              <div className="month-events">{dayEvents.map((event, i) => <div className={"month-event month-event--" + event.category} key={event.title + i}>{event.allDay ? null : <span className="event-dot"/>}{event.allDay ? "All day  " : event.time + "  "}{event.title}</div>)}</div>
            </div>;
          })}
        </section>
      </main>
      <aside className="calendar-right-rail"><button aria-label="More options"><Glyph icon={MoreVertical}/></button><div/><button aria-label="New event" onClick={() => setShowAdd(true)}><Glyph icon={Plus}/></button></aside>
    </div>
  </div>;
}

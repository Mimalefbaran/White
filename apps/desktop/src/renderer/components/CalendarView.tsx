import { useState } from "react";
import {
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  CalendarSearch,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ListTodo,
  MoreHorizontal,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";

type EventKind = "study" | "work" | "game";

interface CalendarEvent {
  id: string;
  title: string;
  time: string;
  kind: EventKind;
  top: number;
  height: number;
  allDay?: boolean;
  span?: number;
  detail: string;
}

const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;
const EVENTS: CalendarEvent[] = [
  { id: "exams", title: "Exams", time: "09 AM - 10 AM", kind: "study", top: 0, height: 0, allDay: true, span: 3, detail: "Exams · Study calendar" },
  { id: "read", title: "Read Chapter 2", time: "10 AM - 11 AM", kind: "study", top: 16.6667, height: 16.6667, detail: "Tuesday · 10:00 AM – 11:00 AM" },
  { id: "meeting", title: "Meeting", time: "10 AM - 11 AM", kind: "work", top: 16.6667, height: 16.6667, detail: "Thursday · 10:00 AM – 11:00 AM" },
  { id: "review", title: "Review Paper", time: "10 AM - 11 AM", kind: "study", top: 16.6667, height: 16.6667, detail: "Saturday · 10:00 AM – 11:00 AM" },
  { id: "answers", title: "Answer Questions", time: "10 AM - 11 AM", kind: "work", top: 50, height: 49, detail: "Wednesday · Work calendar" },
  { id: "gaming-wed", title: "Gaming", time: "12 PM - 2 PM", kind: "study", top: 58, height: 39, detail: "Wednesday · 12:00 PM – 2:00 PM" },
  { id: "gaming-fri", title: "Gaming", time: "12 PM - 2 PM", kind: "game", top: 50, height: 33.3333, detail: "Friday · 12:00 PM – 2:00 PM" },
];
const HOURS = ["09", "10", "11", "12", "13", "14", "15"];

function formatMonth(date: Date) {
  const month = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(date);
  return `${month}, ${date.getUTCFullYear()}`;
}

export function CalendarView() {
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [showCalendarMenu, setShowCalendarMenu] = useState(false);
  const weekAnchor = new Date(Date.UTC(2026, 2, 5 + weekOffset * 7));
  const dateNumbers = DAYS.map((_, index) =>
    new Date(Date.UTC(2026, 2, 5 + weekOffset * 7 + index)).getUTCDate(),
  );

  const dayEvents = (dayIndex: number) => {
    if (dayIndex === 2) return EVENTS.filter((event) => event.id === "answers" || event.id === "gaming-wed");
    if (dayIndex === 1) return EVENTS.filter((event) => event.id === "read");
    if (dayIndex === 3) return EVENTS.filter((event) => event.id === "meeting");
    if (dayIndex === 4) return EVENTS.filter((event) => event.id === "gaming-fri");
    if (dayIndex === 5) return EVENTS.filter((event) => event.id === "review");
    return [];
  };

  return (
    <section className="calendar-view" aria-label="Weekly calendar">
      <div className="calendar-navigation">
        <div className="calendar-navigation__crumbs">
          <button type="button" className="calendar-icon-button" aria-label="Previous page"><ChevronLeft size={18} /></button>
          <button type="button" className="calendar-icon-button" aria-label="Next page"><ChevronRight size={18} /></button>
          <span className="calendar-crumb">Calendar</span>
          <ChevronRight className="calendar-crumb__separator" size={16} />
          <span className="calendar-crumb">Work</span>
          <ChevronRight className="calendar-crumb__separator" size={16} />
          <span className="calendar-crumb calendar-crumb--current">Week View</span>
        </div>
        <div className="calendar-navigation__controls">
          <button type="button" className="calendar-icon-button" aria-label="Previous week" onClick={() => setWeekOffset((value) => value - 1)}><ChevronLeft size={18} /></button>
          <button type="button" className="calendar-today" onClick={() => setWeekOffset(0)}>Today</button>
          <button type="button" className="calendar-icon-button" aria-label="Next week" onClick={() => setWeekOffset((value) => value + 1)}><ChevronRight size={18} /></button>
          <button type="button" className="calendar-icon-button calendar-more" aria-label="More calendar options"><MoreHorizontal size={18} /></button>
        </div>
      </div>

      <header className="calendar-heading">
        <h1>{formatMonth(weekAnchor)}</h1>
        <div className="calendar-summary">
          <span>45 event’s</span><span className="calendar-summary__divider" />
          <span>4 Tasks</span><span className="calendar-summary__divider" />
          <span className="calendar-legend"><i className="calendar-dot calendar-dot--study" />Study</span>
          <span className="calendar-legend"><i className="calendar-dot calendar-dot--work" />Work</span>
          <span className="calendar-legend"><i className="calendar-dot calendar-dot--game" />Game</span>
          <div className="calendar-add-wrap">
            <button type="button" className="calendar-add" onClick={() => setShowCalendarMenu((value) => !value)} aria-expanded={showCalendarMenu}><Plus size={15} /> Add Calendar</button>
            {showCalendarMenu && (
              <div className="calendar-add-menu" role="dialog" aria-label="Add calendar">
                <strong>Calendars</strong>
                <span><i className="calendar-dot calendar-dot--study" /> Study</span>
                <span><i className="calendar-dot calendar-dot--work" /> Work</span>
                <span><i className="calendar-dot calendar-dot--game" /> Game</span>
                <button type="button" onClick={() => setShowCalendarMenu(false)}>Done</button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="calendar-week-grid">
        <div className="calendar-corner" />
        {DAYS.map((day, index) => (
          <div className={index === 1 ? "calendar-day-heading calendar-day-heading--selected" : "calendar-day-heading"} key={day}>
            <span>{day}</span><strong>{String(dateNumbers[index]).padStart(2, "0")}</strong>
          </div>
        ))}
        <div className="calendar-all-day-label">All day</div>
        {DAYS.map((day) => <div className="calendar-all-day-cell" key={day + "-all"} />)}
        <button type="button" className="calendar-event calendar-event--study calendar-event--all-day" style={{ gridColumn: "4 / span 3", gridRow: "2" }} onClick={() => setSelectedEvent(EVENTS[0] ?? null)}>
          <strong>Exams</strong><small>09 AM - 10 AM</small>
        </button>
        <div className="calendar-time-axis">{HOURS.map((hour) => <span key={hour}>{hour}</span>)}</div>
        {DAYS.map((day, index) => (
          <div className={index === 1 ? "calendar-day-lane calendar-day-lane--selected" : "calendar-day-lane"} key={day + "-lane"} style={{ gridColumn: index + 2, gridRow: 3 }}>
            {index === 0 && <div className="calendar-now-line"><i /></div>}
            {dayEvents(index).map((event) => (
              <button type="button" key={event.id} className={`calendar-event calendar-event--${event.kind} calendar-event--${event.id}`} style={{ top: `${event.top}%`, height: `${event.height}%` }} onClick={() => setSelectedEvent(event)} aria-label={`${event.title}, ${event.time}`}>
                <span className="calendar-event__grip" /><strong>{event.title}</strong><small>{event.time}</small><span className="calendar-event__grip calendar-event__grip--bottom" />
              </button>
            ))}
          </div>
        ))}
      </div>

      <div className="calendar-bottom-tools" aria-label="Calendar tools">
        <button type="button" className="calendar-icon-button" aria-label="Create event"><CalendarPlus size={18} /></button>
        <button type="button" className="calendar-icon-button" aria-label="Tasks"><CalendarCheck size={18} /></button>
        <button type="button" className="calendar-icon-button" aria-label="Time settings"><Clock3 size={18} /></button>
        <button type="button" className="calendar-icon-button" aria-label="Search calendar"><CalendarSearch size={18} /></button>
        <button type="button" className="calendar-icon-button" aria-label="Calendar reminders"><CalendarClock size={18} /></button>
        <button type="button" className="calendar-icon-button" aria-label="Refresh calendar"><RefreshCw size={18} /></button>
        <button type="button" className="calendar-icon-button" aria-label="Task list"><ListTodo size={18} /></button>
      </div>

      {selectedEvent && (
        <div className="calendar-detail-backdrop" onClick={() => setSelectedEvent(null)}>
          <div className="calendar-event-detail" role="dialog" aria-modal="true" aria-label={selectedEvent.title} onClick={(event) => event.stopPropagation()}>
            <button type="button" className="calendar-detail-close" aria-label="Close event details" onClick={() => setSelectedEvent(null)}><X size={17} /></button>
            <span className={`calendar-detail-dot calendar-detail-dot--${selectedEvent.kind}`} />
            <h2>{selectedEvent.title}</h2><p>{selectedEvent.detail}</p><span className="calendar-detail-time">{selectedEvent.time}</span>
          </div>
        </div>
      )}
    </section>
  );
}

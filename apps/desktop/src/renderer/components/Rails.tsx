import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarSearch,
  CircleHelp,
  EllipsisVertical,
  ListTodo,
  RefreshCw,
  Settings,
  Settings2,
  SquarePen,
} from "lucide-react";
import { Glyph } from "./Glyph";

export function LeftRail({ onCalendarClick }: { onCalendarClick?: () => void }) {
  return (
    <nav className="rail rail--left" aria-label="Workspace">
      <button type="button" className="icon-btn rail__btn" aria-label="Customize">
        <Glyph icon={Settings2} />
      </button>
      <button type="button" className="icon-btn rail__btn" aria-label="Calendar" onClick={onCalendarClick}>
        <Glyph icon={CalendarDays} />
      </button>
      <button type="button" className="icon-btn rail__btn" aria-label="Help">
        <Glyph icon={CircleHelp} />
      </button>
      <button type="button" className="icon-btn rail__btn" aria-label="Settings">
        <Glyph icon={Settings} />
      </button>
    </nav>
  );
}

export function RightRail({ calendarMode = false, onCreateEvent }: { calendarMode?: boolean; onCreateEvent?: () => void }) {
  return (
    <aside className={calendarMode ? "rail rail--right rail--right-calendar" : "rail rail--right"} aria-label="Workspace actions">
      <button type="button" className="icon-btn rail__btn rail__btn--top" aria-label="More options">
        <Glyph icon={EllipsisVertical} />
      </button>
      {calendarMode && (
        <div className="calendar-rail-tools" aria-label="Calendar tools">
          <button type="button" className="icon-btn rail__btn" aria-label="Create event" onClick={onCreateEvent}><Glyph icon={CalendarPlus} /></button>
          <button type="button" className="icon-btn rail__btn" aria-label="Tasks"><Glyph icon={CalendarCheck} /></button>
          <button type="button" className="icon-btn rail__btn" aria-label="Time settings"><Glyph icon={CalendarClock} /></button>
          <button type="button" className="icon-btn rail__btn" aria-label="Search calendar"><Glyph icon={CalendarSearch} /></button>
          <button type="button" className="icon-btn rail__btn" aria-label="Refresh calendar"><Glyph icon={RefreshCw} /></button>
          <button type="button" className="icon-btn rail__btn" aria-label="Task list"><Glyph icon={ListTodo} /></button>
          <button type="button" className="icon-btn rail__btn" aria-label="Calendar options"><Glyph icon={CalendarDays} /></button>
        </div>
      )}
      <button type="button" className="icon-btn rail__btn rail__btn--bottom" aria-label="New note">
        <Glyph icon={SquarePen} />
      </button>
    </aside>
  );
}

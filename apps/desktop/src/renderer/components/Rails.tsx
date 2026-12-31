import { CalendarDays, CircleHelp, EllipsisVertical, Settings, Settings2, SquarePen } from "lucide-react";
import { Glyph } from "./Glyph";

export function LeftRail({ onSettings, onCalendar, calendarActive }: { onSettings: () => void; onCalendar: () => void; calendarActive: boolean }) {
  return (
    <nav className="rail rail--left" aria-label="Workspace">
      <button type="button" className="icon-btn rail__btn" aria-label="Customize">
        <Glyph icon={Settings2} />
      </button>
      <button
        type="button"
        className={"icon-btn rail__btn" + (calendarActive ? " rail__btn--active" : "")}
        aria-label="Calendar"
        onClick={onCalendar}
      >
        <Glyph icon={CalendarDays} />
      </button>
      <button type="button" className="icon-btn rail__btn" aria-label="Help">
        <Glyph icon={CircleHelp} />
      </button>
      <button type="button" className="icon-btn rail__btn" aria-label="Settings" onClick={onSettings}>
        <Glyph icon={Settings} />
      </button>
    </nav>
  );
}

export function RightRail() {
  return (
    <aside className="rail rail--right" aria-label="Note actions">
      <button type="button" className="icon-btn rail__btn rail__btn--top" aria-label="More options">
        <Glyph icon={EllipsisVertical} />
      </button>
      <button type="button" className="icon-btn rail__btn rail__btn--bottom" aria-label="New note">
        <Glyph icon={SquarePen} />
      </button>
    </aside>
  );
}

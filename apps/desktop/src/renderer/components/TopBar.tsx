import { Calendar, File, GalleryVerticalEnd, LayoutDashboard, PanelLeft, PanelRight, Plus, Search, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Glyph } from "./Glyph";

interface TabProps {
  icon: LucideIcon;
  label: string;
  active?: boolean;
}

function Tab({ icon, label, active = false }: TabProps) {
  return (
    <div className={active ? "tab tab--active" : "tab"} role="tab" aria-selected={active}>
      <Glyph icon={icon} />
      <span className="tab__label">{label}</span>
      <button type="button" className="tab__close" aria-label={`Close ${label}`}>
        <Glyph icon={X} />
      </button>
    </div>
  );
}

interface TopBarLeadingProps {
  noteLabel: string;
}

interface TabStripProps extends TopBarLeadingProps {
  otherTabs: readonly { kind: string; label: string }[];
  tabListOpen: boolean;
  onToggleTabList: () => void;
}

/** Sidebar toggle (left rail column). */
export function SidebarToggle() {
  return (
    <button type="button" className="icon-btn topbar__cell topbar__sidebar--left" aria-label="Toggle left sidebar">
      <Glyph icon={PanelLeft} />
    </button>
  );
}

/** Search, tabs, new tab and the tab list. */
export function TabStrip({ noteLabel, otherTabs, tabListOpen, onToggleTabList }: TabStripProps) {
  return (
    <div className="topbar__strip">
      <button type="button" className="icon-btn topbar__search" aria-label="Search">
        <Glyph icon={Search} />
      </button>
      <div className="tabs" role="tablist">
        <Tab icon={File} label={noteLabel} active />
        {otherTabs.map((t) => (
          <Tab key={t.kind} icon={t.kind === "calendar" ? Calendar : LayoutDashboard} label={t.label} />
        ))}
        <button type="button" className="icon-btn tabs__new" aria-label="New tab">
          <Glyph icon={Plus} />
        </button>
      </div>
      <button
        type="button"
        className="icon-btn topbar__tablist"
        aria-label="Tab list"
        title="Tab list"
        aria-pressed={tabListOpen}
        onClick={onToggleTabList}
      >
        <Glyph icon={GalleryVerticalEnd} />
      </button>
    </div>
  );
}

/** Right sidebar toggle (right rail column). */
export function RightSidebarToggle() {
  return (
    <button type="button" className="icon-btn topbar__cell topbar__sidebar--right" aria-label="Toggle right sidebar">
      <Glyph icon={PanelRight} />
    </button>
  );
}

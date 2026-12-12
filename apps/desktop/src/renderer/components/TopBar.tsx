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
      <button type="button" className="tab__close" aria-label={"Close " + label}>
        <Glyph icon={X} />
      </button>
    </div>
  );
}

interface TabStripProps {
  noteLabel: string;
  otherTabs: readonly { kind: string; label: string }[];
  searchOpen: boolean;
  onOpenSearch: () => void;
}

interface SearchFieldProps {
  query: string;
  onQueryChange: (query: string) => void;
}

/** Search input shown in the top bar while the results panel is open. */
export function SearchField({ query, onQueryChange }: SearchFieldProps) {
  return (
    <label className="topbar__search-field">
      <Glyph icon={Search} size={19} />
      <input
        className="topbar__search-input"
        type="search"
        maxLength={200}
        placeholder="Search"
        aria-label="Search"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
        autoFocus
      />
      <span className="topbar__search-shortcut" aria-hidden="true">⌘</span>
    </label>
  );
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
export function TabStrip({ noteLabel, otherTabs, searchOpen, onOpenSearch }: TabStripProps) {
  return (
    <div className="topbar__strip">
      {!searchOpen && (
        <button type="button" className="icon-btn topbar__search" aria-label="Search" onClick={onOpenSearch}>
          <Glyph icon={Search} />
        </button>
      )}
      <div className="tabs" role="tablist">
        <Tab icon={File} label={noteLabel} active />
        {otherTabs.map((tab) => (
          <Tab key={tab.kind} icon={tab.kind === "calendar" ? Calendar : LayoutDashboard} label={tab.label} />
        ))}
        <button type="button" className="icon-btn tabs__new" aria-label="New tab">
          <Glyph icon={Plus} />
        </button>
      </div>
      <button type="button" className="icon-btn topbar__tablist" aria-label="Tab list">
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

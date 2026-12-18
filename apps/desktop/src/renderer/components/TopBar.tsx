import { Calendar, File, GalleryVerticalEnd, LayoutDashboard, PanelLeft, PanelRight, Plus, Search, X, Settings as SettingsIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Glyph } from "./Glyph";

interface TabProps {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  onClick?: () => void;
  onClose?: () => void;
}

function Tab({ icon, label, active = false, onClick, onClose }: TabProps) {
  return (
    <div className={active ? "tab tab--active" : "tab"} role="tab" aria-selected={active}
      onClick={onClick} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") onClick?.(); }}
      tabIndex={0}>
      <Glyph icon={icon} />
      <span className="tab__label">{label}</span>
      {onClose && <button type="button" className="tab__close" aria-label={`Close ${label}`}
        onClick={(event) => { event.stopPropagation(); onClose(); }}>
        <Glyph icon={X} />
      </button>}
    </div>
  );
}

interface TabPropsTop {
  noteLabel: string;
  otherTabs: readonly { kind: string; label: string }[];
  settingsOpen: boolean;
  onNoteTabClick: () => void;
  onSettingsTabClick: () => void;
  onCloseSettings: () => void;
}

export function SidebarToggle() {
  return (
    <button type="button" className="icon-btn topbar__cell topbar__sidebar--left" aria-label="Toggle left sidebar">
      <Glyph icon={PanelLeft} />
    </button>
  );
}

export function TabStrip({ noteLabel, otherTabs, settingsOpen, onNoteTabClick, onSettingsTabClick, onCloseSettings }: TabPropsTop) {
  return (
    <div className="topbar__strip">
      <button type="button" className="icon-btn topbar__search" aria-label="Search">
        <Glyph icon={Search} />
      </button>
      <div className="tabs" role="tablist">
        <Tab icon={File} label={noteLabel} active={!settingsOpen} onClick={onNoteTabClick} />
        {otherTabs.map((t) => (
          <Tab key={t.kind} icon={t.kind === "calendar" ? Calendar : LayoutDashboard} label={t.label} />
        ))}
        {settingsOpen && <Tab icon={SettingsIcon} label="Settings" active onClick={onSettingsTabClick} onClose={onCloseSettings} />}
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

export function RightSidebarToggle() {
  return (
    <button type="button" className="icon-btn topbar__cell topbar__sidebar--right" aria-label="Toggle right sidebar">
      <Glyph icon={PanelRight} />
    </button>
  );
}

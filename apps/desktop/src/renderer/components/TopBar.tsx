import {
  Calendar,
  File,
  FilePlus2,
  GalleryVerticalEnd,
  LayoutDashboard,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Glyph } from "./Glyph";

type WorkspaceTab = "note" | "new-tab";

interface TabProps {
  id: string;
  icon: LucideIcon;
  label: string;
  active?: boolean;
  onSelect?: () => void;
  onClose?: () => void;
}

function Tab({ id, icon, label, active = false, onSelect, onClose }: TabProps) {
  return (
    <div
      className={active ? "tab tab--active" : "tab"}
      data-tab-id={id}
      role="tab"
      aria-selected={active}
      tabIndex={onSelect ? 0 : -1}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (onSelect && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onSelect();
        }
      }}
    >
      <Glyph icon={icon} />
      <span className="tab__label">{label}</span>
      <button
        type="button"
        className="tab__close"
        aria-label={"Close " + label}
        onClick={(event) => {
          event.stopPropagation();
          onClose?.();
        }}
      >
        <Glyph icon={X} />
      </button>
    </div>
  );
}

interface TabStripProps {
  noteLabel: string;
  otherTabs: readonly { kind: string; label: string }[];
  showNoteTab: boolean;
  showNewTab: boolean;
  activeTab: WorkspaceTab;
  onSelectNote: () => void;
  onSelectNewTab: () => void;
  onCloseNote: () => void;
  onCloseNewTab: () => void;
  onNewTab: () => void;
}

/** Search, open tabs, new tab and the tab list. */
export function TabStrip({
  noteLabel,
  otherTabs,
  showNoteTab,
  showNewTab,
  activeTab,
  onSelectNote,
  onSelectNewTab,
  onCloseNote,
  onCloseNewTab,
  onNewTab,
}: TabStripProps) {
  return (
    <div className="topbar__strip">
      <button type="button" className="icon-btn topbar__search" aria-label="Search">
        <Glyph icon={Search} />
      </button>
      <div className="tabs" role="tablist">
        {showNoteTab && (
          <Tab
            id="note"
            icon={File}
            label={noteLabel}
            active={activeTab === "note"}
            onSelect={onSelectNote}
            onClose={onCloseNote}
          />
        )}
        {showNewTab && (
          <Tab
            id="new-tab"
            icon={FilePlus2}
            label="New tab"
            active={activeTab === "new-tab"}
            onSelect={onSelectNewTab}
            onClose={onCloseNewTab}
          />
        )}
        {showNoteTab && !showNewTab &&
          otherTabs.map((tab) => (
            <Tab
              key={tab.kind}
              id={tab.kind}
              icon={tab.kind === "calendar" ? Calendar : LayoutDashboard}
              label={tab.label}
            />
          ))}
        <button
          type="button"
          className="icon-btn tabs__new"
          aria-label="New tab"
          onClick={onNewTab}
        >
          <Glyph icon={Plus} />
        </button>
      </div>
      <button type="button" className="icon-btn topbar__tablist" aria-label="Tab list">
        <Glyph icon={GalleryVerticalEnd} />
      </button>
    </div>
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

/** Right sidebar toggle (right rail column). */
export function RightSidebarToggle() {
  return (
    <button type="button" className="icon-btn topbar__cell topbar__sidebar--right" aria-label="Toggle right sidebar">
      <Glyph icon={PanelRight} />
    </button>
  );
}

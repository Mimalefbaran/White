import { useEffect, useRef } from "react";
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
  newTabs: readonly { id: string; label: string }[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onNewTab: () => void;
}

export function TabStrip({
  noteLabel,
  otherTabs,
  showNoteTab,
  newTabs,
  activeTab,
  onSelectTab,
  onCloseTab,
  onNewTab,
}: TabStripProps) {
  const tabsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tabs = tabsRef.current;
    const active = tabs?.querySelector<HTMLElement>(
      '[data-tab-id="' + activeTab + '"]',
    );
    if (!tabs || !active) return;

    const activeLeft = active.offsetLeft;
    const activeRight = activeLeft + active.offsetWidth;
    const visibleLeft = tabs.scrollLeft;
    // Keep the active tab visible before the New Tab action that follows the tab list.
    const visibleRight = visibleLeft + tabs.clientWidth - 46;

    if (activeLeft < visibleLeft) {
      tabs.scrollTo({ left: activeLeft, behavior: "smooth" });
    } else if (activeRight > visibleRight) {
      tabs.scrollTo({ left: activeRight - (tabs.clientWidth - 46), behavior: "smooth" });
    }
  }, [activeTab, newTabs.length]);

  return (
    <div className="topbar__strip">
      <button type="button" className="icon-btn topbar__search" aria-label="Search">
        <Glyph icon={Search} />
      </button>
      <div className="tabs" role="tablist" ref={tabsRef}>
        {showNoteTab && (
          <Tab
            id="note"
            icon={File}
            label={noteLabel}
            active={activeTab === "note"}
            onSelect={() => onSelectTab("note")}
            onClose={() => onCloseTab("note")}
          />
        )}
        {newTabs.map((tab) => (
          <Tab
            key={tab.id}
            id={tab.id}
            icon={FilePlus2}
            label={tab.label}
            active={activeTab === tab.id}
            onSelect={() => onSelectTab(tab.id)}
            onClose={() => onCloseTab(tab.id)}
          />
        ))}
        {showNoteTab && newTabs.length === 0 &&
          otherTabs.map((tab) => (
            <Tab
              key={tab.kind}
              id={tab.kind}
              icon={tab.kind === "calendar" ? Calendar : LayoutDashboard}
              label={tab.label}
            />
          ))}
        <div className="tabs__new-slot">
          <button
            type="button"
            className="icon-btn tabs__new"
            aria-label="New tab"
            title="New tab"
            data-tooltip="New tab"
            onClick={onNewTab}
          >
            <Glyph icon={Plus} />
          </button>
        </div>
      </div>
      <button type="button" className="icon-btn topbar__tablist" aria-label="Tab list">
        <Glyph icon={GalleryVerticalEnd} />
      </button>
    </div>
  );
}

export function SidebarToggle() {
  return (
    <button type="button" className="icon-btn topbar__cell topbar__sidebar--left" aria-label="Toggle left sidebar">
      <Glyph icon={PanelLeft} />
    </button>
  );
}

export function RightSidebarToggle() {
  return (
    <button type="button" className="icon-btn topbar__cell topbar__sidebar--right" aria-label="Toggle right sidebar">
      <Glyph icon={PanelRight} />
    </button>
  );
}

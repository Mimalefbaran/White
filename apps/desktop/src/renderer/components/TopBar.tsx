import { useEffect, useMemo, useRef, useState } from "react";
import type {
  CSSProperties,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import {
  Calendar,
  ChevronDown,
  File,
  Filter,
  Globe,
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
import type { SearchFilter } from "./SearchPanel";

interface TabItem {
  id: string;
  kind: string;
  label: string;
  groupId: string | null;
}

interface TabGroup {
  id: string;
  name: string;
  color: string;
  accent: string;
  collapseColor: string;
  collapsed: boolean;
  width: number;
  keepEmpty?: boolean;
}

type DropPosition = "before" | "after" | "group";

interface TabProps extends TabItem {
  active?: boolean;
  dragged: boolean;
  dropPosition: DropPosition | null;
  groupAccent?: string;
  contextMenuOpen: boolean;
  onContextMenu: (event: ReactMouseEvent<HTMLDivElement>, tabId: string) => void;
  onDragStart: (event: ReactDragEvent<HTMLDivElement>, tabId: string) => void;
  onDragOverTab: (event: ReactDragEvent<HTMLDivElement>, tabId: string) => void;
  onDropOnTab: (
    event: ReactDragEvent<HTMLDivElement>,
    targetTabId: string,
    position: DropPosition,
  ) => void;
  onDragEnd: () => void;
}

interface TabStripProps {
  noteLabel: string;
  otherTabs: readonly { kind: string; label: string }[];
  searchOpen: boolean;
  onOpenSearch: () => void;
}

const GROUP_PALETTES = [
  { color: "#6d6ff4", accent: "#73df98", collapseColor: "#f18d72" },
  { color: "#b86b4e", accent: "#f0b37e", collapseColor: "#8e4d3a" },
  { color: "#287e78", accent: "#70d6bc", collapseColor: "#1d625e" },
  { color: "#5876c9", accent: "#a7bdff", collapseColor: "#405da9" },
  { color: "#9463b7", accent: "#d7a4ed", collapseColor: "#71458f" },
] as const;

function getDropPosition(event: ReactDragEvent<HTMLDivElement>): DropPosition {
  const rect = event.currentTarget.getBoundingClientRect();
  const relativeX = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
  if (relativeX < 0.24) return "before";
  if (relativeX > 0.76) return "after";
  return "group";
}

function Tab({
  id,
  kind,
  label,
  active = false,
  groupId,
  dragged,
  dropPosition,
  groupAccent,
  contextMenuOpen,
  onContextMenu,
  onDragStart,
  onDragOverTab,
  onDropOnTab,
  onDragEnd,
}: TabProps) {
  const icon: LucideIcon =
    kind === "calendar" ? Calendar : kind === "canvas" ? LayoutDashboard : File;
  const className = [
    "tab",
    active ? "tab--active" : "",
    groupId ? "tab--grouped" : "",
    dragged ? "tab--dragging" : "",
    dropPosition ? `tab--drop-${dropPosition}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={className}
      data-tab-id={id}
      role="tab"
      aria-selected={active}
      draggable={!contextMenuOpen}
      style={groupAccent ? ({ "--group-accent": groupAccent } as CSSProperties) : undefined}
      onContextMenu={(event) => onContextMenu(event, id)}
      onDragStart={(event) => onDragStart(event, id)}
      onDragOver={(event) => onDragOverTab(event, id)}
      onDrop={(event) => onDropOnTab(event, id, getDropPosition(event))}
      onDragEnd={onDragEnd}
    >
      <Glyph icon={icon} />
      <span className="tab__label">{label}</span>
      <button
        type="button"
        className="tab__close"
        aria-label={`Close ${label}`}
        onClick={(event) => event.stopPropagation()}
      >
        <Glyph icon={X} />
      </button>
    </div>
  );
}

const SEARCH_FILTERS: readonly { id: SearchFilter; label: string }[] = [
  { id: "all", label: "All results" },
  { id: "pages", label: "Pages" },
  { id: "canvases", label: "Canvases" },
];

interface SearchFieldProps {
  query: string;
  activeFilter: SearchFilter;
  browserAvailable: boolean;
  onQueryChange: (query: string) => void;
  onFilterChange: (filter: SearchFilter) => void;
  onOpenBrowser: () => void;
}

/** Search input and result-type filter shown in the top bar. */
export function SearchField({
  query,
  activeFilter,
  browserAvailable,
  onQueryChange,
  onFilterChange,
  onOpenBrowser,
}: SearchFieldProps) {
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!filterOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !filterRef.current?.contains(event.target)) {
        setFilterOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [filterOpen]);

  return (
    <div
      className="topbar__search-field"
      onKeyDown={(event) => {
        if (event.key === "Escape" && filterOpen) {
          event.preventDefault();
          event.stopPropagation();
          setFilterOpen(false);
        }
      }}
    >
      <Glyph icon={Search} size={18} />
      <input
        className="topbar__search-input"
        dir="auto"
        type="text"
        maxLength={200}
        placeholder="Search"
        aria-label="Search"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
        autoFocus
      />
      <div className="topbar__search-filter" ref={filterRef}>
        <button
          type="button"
          className={filterOpen || activeFilter !== "all"
            ? "topbar__search-filter-button topbar__search-filter-button--active"
            : "topbar__search-filter-button"}
          aria-label="Filter search results"
          aria-haspopup="menu"
          aria-expanded={filterOpen}
          aria-pressed={activeFilter !== "all"}
          title="Filter search results"
          onClick={() => setFilterOpen((open) => !open)}
        >
          <Glyph icon={Filter} size={18} />
        </button>
        {filterOpen && (
          <div className="topbar__search-filter-menu" role="menu" aria-label="Search filters">
            {SEARCH_FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                role="menuitemradio"
                aria-checked={activeFilter === filter.id}
                className={activeFilter === filter.id
                  ? "topbar__search-filter-option topbar__search-filter-option--active"
                  : "topbar__search-filter-option"}
                onClick={() => {
                  onFilterChange(filter.id);
                  setFilterOpen(false);
                }}
              >
                <span>{filter.label}</span>
                {activeFilter === filter.id && <span aria-hidden="true">✓</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      {browserAvailable && (
        <button
          type="button"
          className="topbar__search-browser-button"
          aria-label="Browse web"
          title="Browse the web in this panel"
          onClick={onOpenBrowser}
        >
          <Glyph icon={Globe} size={18} />
        </button>
      )}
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

/**
 * Tab strip with independent compact and expanded groups.
 * Group membership remains presentation state; note data and persistence are
 * deliberately kept in their existing application layers.
 */
export function TabStrip({ noteLabel, otherTabs, searchOpen, onOpenSearch }: TabStripProps) {
  const [groups, setGroups] = useState<TabGroup[]>([]);
  const [tabs, setTabs] = useState<TabItem[]>([
    { id: "note", kind: "note", label: noteLabel, groupId: null },
    ...otherTabs.map((tab) => ({
      id: tab.kind,
      kind: tab.kind,
      label: tab.label,
      groupId: null,
    })),
  ]);
  const [openGroupMenu, setOpenGroupMenu] = useState<string | null>(null);
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [contextMenu, setContextMenu] = useState<{
    tabId: string;
    left: number;
    top: number;
  } | null>(null);
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    position: DropPosition;
  } | null>(null);
  const [nextGroupNumber, setNextGroupNumber] = useState(1);
  const tabsRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!draggedTabId) return undefined;

    const isTabGroupTarget = (event: DragEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      return Boolean(target?.closest(".tab, .tab-group, .tabs__new"));
    };

    const handleDragOverOutsideTabs = (event: DragEvent) => {
      if (isTabGroupTarget(event)) return;
      const source = tabs.find((tab) => tab.id === draggedTabId);
      if (!source?.groupId) return;

      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      setDropTarget({ id: "ungroup-zone", position: "group" });
    };

    const handleDropOutsideTabs = (event: DragEvent) => {
      if (isTabGroupTarget(event)) return;
      const sourceTabId =
        event.dataTransfer?.getData("text/plain") || draggedTabId;
      const source = tabs.find((tab) => tab.id === sourceTabId);
      if (!source?.groupId) return;

      event.preventDefault();
      const nextTabs = tabs.map((tab) =>
        tab.id === sourceTabId ? { ...tab, groupId: null } : tab,
      );
      setTabs(nextTabs);
      setGroups((current) =>
        current.filter(
          (group) =>
            group.keepEmpty || nextTabs.some((tab) => tab.groupId === group.id),
        ),
      );
      setDropTarget(null);
      setDraggedTabId(null);
    };

    document.addEventListener("dragover", handleDragOverOutsideTabs);
    document.addEventListener("drop", handleDropOutsideTabs);
    return () => {
      document.removeEventListener("dragover", handleDragOverOutsideTabs);
      document.removeEventListener("drop", handleDropOutsideTabs);
    };
  }, [draggedTabId, tabs]);

  const groupMap = useMemo(
    () => new Map(groups.map((group) => [group.id, group])),
    [groups],
  );

  // Render each group at the position of its first member. Loose tabs stay
  // interleaved with groups and preserve their relative order.
  const entries = useMemo(() => {
    const seen = new Set<string>();
    const usedGroupIds = new Set(
      tabs.map((tab) => tab.groupId).filter((id): id is string => Boolean(id)),
    );
    const result: Array<
      | { type: "tab"; tab: TabItem }
      | { type: "group"; group: TabGroup; tabs: TabItem[] }
    > = [];

    for (const tab of tabs) {
      const group = tab.groupId ? groupMap.get(tab.groupId) : undefined;
      if (!group) {
        result.push({ type: "tab", tab });
        continue;
      }
      if (seen.has(group.id)) continue;
      seen.add(group.id);
      result.push({
        type: "group",
        group,
        tabs: tabs.filter((item) => item.groupId === group.id),
      });
    }

    const pinnedEmptyGroups = groups
      .filter((group) => group.keepEmpty && !usedGroupIds.has(group.id))
      .map((group) => ({ type: "group" as const, group, tabs: [] }));

    return [...pinnedEmptyGroups, ...result];
  }, [groupMap, groups, tabs]);

  useEffect(() => {
    setTabs((current) =>
      current.map((tab) => (tab.id === "note" ? { ...tab, label: noteLabel } : tab)),
    );
  }, [noteLabel]);

  useEffect(() => {
    if (!renamingGroup) return;
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
  }, [renamingGroup]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setContextMenu(null);
      setOpenGroupMenu(null);
      setRenamingGroup(null);
      setDropTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const beginRename = (group: TabGroup) => {
    setRenameValue(group.name);
    setRenamingGroup(group.id);
    setOpenGroupMenu(null);
  };

  const commitRename = () => {
    if (!renamingGroup) return;
    const nextName = renameValue.trim() || "Untitled group";
    setGroups((current) =>
      current.map((group) =>
        group.id === renamingGroup ? { ...group, name: nextName } : group,
      ),
    );
    setRenamingGroup(null);
  };

  const applyTabMembership = (nextTabs: TabItem[], expandGroupId?: string) => {
    setTabs(nextTabs);
    setGroups((current) =>
      current
        .filter(
          (group) =>
            group.keepEmpty || nextTabs.some((tab) => tab.groupId === group.id),
        )
        .map((group) =>
          group.id === expandGroupId ? { ...group, collapsed: false } : group,
        ),
    );
  };

  const moveTabToGroup = (tabId: string, targetGroupId: string | null) => {
    const source = tabs.find((tab) => tab.id === tabId);
    if (!source || source.groupId === targetGroupId) return;

    const nextTabs = tabs.map((tab) =>
      tab.id === tabId ? { ...tab, groupId: targetGroupId } : tab,
    );
    applyTabMembership(nextTabs, targetGroupId ?? undefined);
    setContextMenu(null);
  };

  /**
   * Dropping one tab directly onto another is the gesture that creates a
   * group. If either tab already belongs to a group, the dropped tab joins
   * the target's group (or the source's group when the target is ungrouped).
   */
  const reorderTab = (
    sourceTabId: string,
    targetTabId: string,
    position: "before" | "after",
    targetGroupId: string | null,
  ) => {
    if (sourceTabId === targetTabId) return;
    const source = tabs.find((tab) => tab.id === sourceTabId);
    if (!source || !tabs.some((tab) => tab.id === targetTabId)) return;

    const nextTabs = tabs.filter((tab) => tab.id !== sourceTabId);
    const targetIndex = nextTabs.findIndex((tab) => tab.id === targetTabId);
    if (targetIndex < 0) return;

    const validGroupId =
      targetGroupId && groups.some((group) => group.id === targetGroupId)
        ? targetGroupId
        : null;
    const moved = { ...source, groupId: validGroupId };
    nextTabs.splice(targetIndex + (position === "after" ? 1 : 0), 0, moved);
    applyTabMembership(nextTabs, validGroupId ?? undefined);
    setContextMenu(null);
  };

  const createGroupWithTabs = (tabIds: readonly string[]) => {
    const selected = new Set(tabIds.filter((id) => tabs.some((tab) => tab.id === id)));
    if (selected.size < 2) return;

    const groupId = `group-new-${nextGroupNumber}`;
    const palette =
      GROUP_PALETTES[nextGroupNumber % GROUP_PALETTES.length] ??
      GROUP_PALETTES[0]!;
    const newGroup: TabGroup = {
      id: groupId,
      name: "",
      ...palette,
      collapsed: false,
      width: 244,
    };
    const nextTabs = tabs.map((tab) =>
      selected.has(tab.id) ? { ...tab, groupId } : tab,
    );

    setNextGroupNumber((value) => value + 1);
    setGroups((current) => [
      ...current.filter(
        (group) =>
          group.keepEmpty || nextTabs.some((tab) => tab.groupId === group.id),
      ),
      newGroup,
    ]);
    setTabs(nextTabs);
    setRenameValue("");
    setRenamingGroup(groupId);
    setContextMenu(null);
  };

  const dropTabOnTab = (
    event: ReactDragEvent<HTMLDivElement>,
    targetTabId: string,
    position: DropPosition,
  ) => {
    event.preventDefault();
    event.stopPropagation();

    const sourceTabId =
      event.dataTransfer.getData("text/plain") || draggedTabId;
    if (!sourceTabId || sourceTabId === targetTabId) return;

    const source = tabs.find((tab) => tab.id === sourceTabId);
    const target = tabs.find((tab) => tab.id === targetTabId);
    if (!source || !target) return;

    if (position === "before" || position === "after") {
      reorderTab(sourceTabId, targetTabId, position, target.groupId);
    } else if (target.groupId) {
      if (source.groupId !== target.groupId) {
        moveTabToGroup(sourceTabId, target.groupId);
      }
    } else {
      // Dropping a grouped tab on a loose tab moves only that pair into a new group.
      createGroupWithTabs([sourceTabId, targetTabId]);
    }

    setDropTarget(null);
    setDraggedTabId(null);
  };

    const ungroup = (groupId: string) => {
    const nextTabs = tabs.map((tab) =>
      tab.groupId === groupId ? { ...tab, groupId: null } : tab,
    );
    setTabs(nextTabs);
    setGroups((current) => current.filter((group) => group.id !== groupId));
    setOpenGroupMenu(null);
  };

  const cycleGroupColor = (groupId: string) => {
    setGroups((current) =>
      current.map((group) => {
        if (group.id !== groupId) return group;
        const currentIndex = GROUP_PALETTES.findIndex((palette) => palette.color === group.color);
        const nextPalette = GROUP_PALETTES[(currentIndex + 1) % GROUP_PALETTES.length] ?? GROUP_PALETTES[0]!;
        return { ...group, ...nextPalette };
      }),
    );
    setOpenGroupMenu(null);
  };

  const createGroupFromTab = (tabId: string) => {
    const groupId = `group-new-${nextGroupNumber}`;
    const palette = GROUP_PALETTES[nextGroupNumber % GROUP_PALETTES.length] ?? GROUP_PALETTES[0]!;
    const newGroup: TabGroup = {
      id: groupId,
      name: "New group",
      ...palette,
      collapsed: false,
      width: 204,
    };
    const nextTabs = tabs.map((tab) =>
      tab.id === tabId ? { ...tab, groupId } : tab,
    );
    setNextGroupNumber((current) => current + 1);
    setGroups((current) => [
      ...current.filter(
        (group) =>
          group.keepEmpty || nextTabs.some((tab) => tab.groupId === group.id),
      ),
      newGroup,
    ]);
    setTabs(nextTabs);
    beginRename(newGroup);
    setContextMenu(null);
  };

  const handleContextMenu = (
    event: ReactMouseEvent<HTMLDivElement>,
    tabId: string,
  ) => {
    event.preventDefault();
    const bounds = tabsRef.current?.getBoundingClientRect();
    const left = bounds
      ? Math.max(0, Math.min(event.clientX - bounds.left, bounds.width - 220))
      : 0;
    setContextMenu({ tabId, left, top: 46 });
    setOpenGroupMenu(null);
  };

  const handleDragStart = (
    event: ReactDragEvent<HTMLDivElement>,
    tabId: string,
  ) => {
    setDraggedTabId(tabId);
    setDropTarget(null);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", tabId);
  };

  const handleDragOverTab = (
    event: ReactDragEvent<HTMLDivElement>,
    tabId: string,
  ) => {
    if (!draggedTabId || draggedTabId === tabId) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    setDropTarget({ id: tabId, position: getDropPosition(event) });
  };

  const handleDragEnd = () => {
    setDraggedTabId(null);
    setDropTarget(null);
  };

  const handleDropOnGroup = (
    event: ReactDragEvent<HTMLDivElement>,
    targetGroupId: string,
  ) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(".tab")) return;
    event.preventDefault();
    event.stopPropagation();
    const tabId = event.dataTransfer.getData("text/plain") || draggedTabId;
    if (tabId) moveTabToGroup(tabId, targetGroupId);
    setDropTarget(null);
    setDraggedTabId(null);
  };

  const handleDragOverEmptyStrip = (
    event: ReactDragEvent<HTMLDivElement>,
  ) => {
    if (!draggedTabId) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(".tab, .tab-group")) return;
    const source = tabs.find((tab) => tab.id === draggedTabId);
    if (!source?.groupId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTarget({ id: "ungroup-zone", position: "group" });
  };

  const handleDropOnEmptyStrip = (
    event: ReactDragEvent<HTMLDivElement>,
  ) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(".tab, .tab-group")) return;
    event.preventDefault();
    event.stopPropagation();
    const tabId = event.dataTransfer.getData("text/plain") || draggedTabId;
    const source = tabs.find((tab) => tab.id === tabId);
    if (source?.groupId) {
      const nextTabs = tabs.map((tab) =>
        tab.id === tabId ? { ...tab, groupId: null } : tab,
      );
      applyTabMembership(nextTabs);
    }
    setDropTarget(null);
    setDraggedTabId(null);
  };

  const resizeGroup = (
    event: ReactPointerEvent<HTMLSpanElement>,
    group: TabGroup,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = group.width;
    const compactThreshold = 104;

    const onMove = (moveEvent: PointerEvent) => {
      const width = Math.max(54, Math.min(420, startWidth + moveEvent.clientX - startX));
      const compact = width < compactThreshold;
      setGroups((current) =>
        current.map((item) =>
          item.id === group.id
            ? { ...item, width: compact ? 54 : width, collapsed: compact }
            : item,
        ),
      );
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const contextTab = contextMenu
    ? tabs.find((tab) => tab.id === contextMenu.tabId)
    : undefined;

  return (
    <div className="topbar__strip">
      {!searchOpen && (
        <button type="button" className="icon-btn topbar__search" aria-label="Search" onClick={onOpenSearch}>
          <Glyph icon={Search} />
        </button>
      )}

      <div
        className={[
          "tabs",
          dropTarget?.id === "ungroup-zone" ? "tabs--ungroup-target" : "",
        ].filter(Boolean).join(" ")}
        role="tablist"
        ref={tabsRef}
        onDragOver={handleDragOverEmptyStrip}
        onDrop={handleDropOnEmptyStrip}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDropTarget((current) =>
              current?.id === "ungroup-zone" ? null : current,
            );
          }
        }}
      >
        {entries.map((entry) => {
          if (entry.type === "tab") {
            const tab = entry.tab;
            return (
              <Tab
                key={tab.id}
                {...tab}
                active={tab.id === "note"}
                contextMenuOpen={contextMenu?.tabId === tab.id}
                dragged={draggedTabId === tab.id}
                dropPosition={dropTarget?.id === tab.id ? dropTarget.position : null}
                onContextMenu={handleContextMenu}
                onDragStart={handleDragStart}
                onDragOverTab={handleDragOverTab}
                onDropOnTab={dropTabOnTab}
                onDragEnd={handleDragEnd}
              />
            );
          }
          const { group } = entry;
          const members = entry.tabs;
          if (members.length === 0 && !group.keepEmpty) return null;

          return (
            <div
              className={[
                "tab-group",
                group.collapsed ? "tab-group--collapsed" : "",
                dropTarget?.id === group.id ? "tab-group--drop-target" : "",
              ].filter(Boolean).join(" ")}
              key={group.id}
              data-group-id={group.id}
              data-collapsed={group.collapsed}
              data-group-width={group.width}
              style={
                {
                  "--group-color": group.color,
                  "--group-accent": group.accent,
                  "--group-collapse-color": group.collapseColor,
                  "--group-width": `${group.width}px`,
                } as CSSProperties
              }
              onDragOver={(event) => {
                const target = event.target instanceof Element ? event.target : null;
                const sourceAlreadyInGroup = tabs.some(
                  (tab) => tab.id === draggedTabId && tab.groupId === group.id,
                );
                if (!draggedTabId || sourceAlreadyInGroup || target?.closest(".tab")) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropTarget({ id: group.id, position: "group" });
              }}
              onDrop={(event) => handleDropOnGroup(event, group.id)}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setDropTarget((current) =>
                    current?.id === group.id ? null : current,
                  );
                }
              }}
            >
              {group.collapsed ? (
                <button
                  type="button"
                  className="tab-group__compact"
                  aria-label={`Expand ${group.name}`}
                  aria-expanded="false"
                  title={group.name}
                  onClick={() =>
                    setGroups((current) =>
                      current.map((item) =>
                        item.id === group.id
                          ? { ...item, collapsed: false, width: Math.max(item.width, 204) }
                          : item,
                      ),
                    )
                  }
                >
                  <Glyph icon={ChevronDown} size={16} />
                </button>
              ) : (
                <>
                  <div className="tab-group__title">
                    {renamingGroup === group.id ? (
                      <input
                        ref={renameInputRef}
                        className="tab-group__rename-input"
                        aria-label="Group name"
                        value={renameValue}
                        onChange={(event) => setRenameValue(event.target.value)}
                        onBlur={commitRename}
                        onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
                          if (event.key === "Enter") commitRename();
                          if (event.key === "Escape") setRenamingGroup(null);
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        className="tab-group__name"
                        title="Double-click to rename group"
                        onDoubleClick={() => beginRename(group)}
                      >
                        <span>{group.name}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      className="tab-group__menu-trigger"
                      aria-label={`Options for ${group.name}`}
                      aria-haspopup="menu"
                      aria-expanded={openGroupMenu === group.id}
                      onClick={() =>
                        setOpenGroupMenu((current) => (current === group.id ? null : group.id))
                      }
                    >
                      <Glyph icon={ChevronDown} size={16} />
                    </button>

                    {openGroupMenu === group.id && (
                      <div className="tab-group__menu" role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => beginRename(group)}
                        >
                          Rename group
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => cycleGroupColor(group.id)}
                        >
                          Change group color
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setGroups((current) =>
                              current.map((item) =>
                                item.id === group.id ? { ...item, collapsed: true, width: 54 } : item,
                              ),
                            );
                            setOpenGroupMenu(null);
                          }}
                        >
                          Collapse group
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => ungroup(group.id)}
                        >
                          Ungroup tabs
                        </button>
                      </div>
                    )}

                    <span
                      className="tab-group__resize-handle"
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={`Resize ${group.name} group`}
                      title="Drag to resize; drag narrower to collapse"
                      onPointerDown={(event) => resizeGroup(event, group)}
                    />
                  </div>

                  {!group.collapsed && (
                    <div className="tab-group__tabs">
                      {members.map((tab) => (
                        <Tab
                          key={tab.id}
                          {...tab}
                          active={tab.id === "note"}
                          contextMenuOpen={contextMenu?.tabId === tab.id}
                          groupAccent={group.accent}
                          dragged={draggedTabId === tab.id}
                          dropPosition={dropTarget?.id === tab.id ? dropTarget.position : null}
                          onContextMenu={handleContextMenu}
                          onDragStart={handleDragStart}
                          onDragOverTab={handleDragOverTab}
                          onDropOnTab={dropTabOnTab}
                          onDragEnd={handleDragEnd}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}

        {contextMenu && contextTab && (
          <div
            className="tabs__context-menu"
            role="menu"
            style={{ left: contextMenu.left, top: contextMenu.top }}
          >
            {groups
              .filter((group) => group.id !== contextTab.groupId)
              .map((group) => (
                <button
                  key={group.id}
                  type="button"
                  role="menuitem"
                  onClick={() => moveTabToGroup(contextTab.id, group.id)}
                >
                  Move to {group.name}
                </button>
              ))}
            {contextTab.groupId && (
              <button
                type="button"
                role="menuitem"
                onClick={() => moveTabToGroup(contextTab.id, null)}
              >
                Remove from {groups.find((group) => group.id === contextTab.groupId)?.name ?? "group"}
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => createGroupFromTab(contextTab.id)}
            >
              Create group from this tab
            </button>
          </div>
        )}
      </div>

      <button type="button" className="icon-btn tabs__new" aria-label="New tab">
        <Glyph icon={Plus} />
      </button>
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

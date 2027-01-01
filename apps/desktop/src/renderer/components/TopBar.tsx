import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  CSSProperties,
  DragEvent as ReactDragEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import {
  Calendar,
  ChevronRight,
  File,
  FilePlus2,
  GalleryVerticalEnd,
  LayoutDashboard,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  Settings,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Glyph } from "./Glyph";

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
  collapsed: boolean;
  keepEmpty?: boolean;
}

type DropPosition = "before" | "after" | "group";

interface TabProps extends TabItem {
  active?: boolean;
  onSelect?: () => void;
  onClose?: () => void;
  dragged: boolean;
  dropPosition: DropPosition | null;
  groupName?: string;
  groupIndicatorHovered?: boolean;
  editingGroupName?: boolean;
  groupNameDraft?: string;
  onGroupNameDraftChange?: (value: string) => void;
  onStartGroupNameEdit?: (groupId: string, name: string) => void;
  onCommitGroupNameEdit?: () => void;
  onCancelGroupNameEdit?: () => void;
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
  showNoteTab: boolean;
  newTabs: readonly { id: string; label: string; kind?: string }[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onNewTab: () => void;
  searchOpen: boolean;
  onOpenSearch: () => void;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  onCloseSearch: () => void;
}

const GROUP_COLORS = ["#6d6ff4", "#b86b4e", "#287e78", "#5876c9", "#9463b7"] as const;

function getDropPosition(event: ReactDragEvent<HTMLDivElement>): DropPosition {
  const rect = event.currentTarget.getBoundingClientRect();
  const relativeX = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
  if (relativeX < 0.24) return "before";
  if (relativeX > 0.76) return "after";
  return "group";
}

function updateTabMenuIndicatorPosition(menu: HTMLElement, target: EventTarget | null) {
  const targetElement = target instanceof Element ? target : null;
  const item = targetElement?.closest<HTMLElement>('[role="menuitem"]:not(:disabled)');
  if (!item || item.closest('[role="menu"]') !== menu) return;

  const menuRect = menu.getBoundingClientRect();
  const itemRect = item.getBoundingClientRect();
  const indicatorSize = 28;
  const center =
    itemRect.top + itemRect.height / 2 - menuRect.top - menu.clientTop;
  const maxPosition = Math.max(0, menu.clientHeight - indicatorSize);
  const minPosition = Math.min(4, maxPosition);
  const position = Math.min(
    Math.max(center - indicatorSize / 2, minPosition),
    maxPosition,
  );

  menu.style.setProperty("--menu-indicator-y", position.toFixed(2) + "px");
}

function Tab({
  id,
  kind,
  label,
  active = false,
  onSelect,
  onClose,
  groupId,
  dragged,
  dropPosition,
  groupName,
  groupIndicatorHovered = false,
  editingGroupName = false,
  groupNameDraft = "",
  onGroupNameDraftChange,
  onStartGroupNameEdit,
  onCommitGroupNameEdit,
  onCancelGroupNameEdit,
  contextMenuOpen,
  onContextMenu,
  onDragStart,
  onDragOverTab,
  onDropOnTab,
  onDragEnd,
}: TabProps) {
  const icon: LucideIcon =
    kind === "calendar" ? Calendar : kind === "canvas" ? LayoutDashboard : kind === "new-tab" ? FilePlus2 : kind === "settings" ? Settings : File;
  const className = [
    "tab",
    active ? "tab--active" : "",
    groupId ? "tab--grouped" : "",
    groupIndicatorHovered ? "tab--group-indicator-hovered" : "",
    dragged ? "tab--dragging" : "",
    dropPosition ? `tab--drop-${dropPosition}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={className}
      data-tab-id={id}
      data-group-name={groupId ? groupName : undefined}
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
      draggable={!contextMenuOpen}
      onContextMenu={(event) => onContextMenu(event, id)}
      onDragStart={(event) => onDragStart(event, id)}
      onDragOver={(event) => onDragOverTab(event, id)}
      onDrop={(event) => onDropOnTab(event, id, getDropPosition(event))}
      onDragEnd={onDragEnd}
    >
      <Glyph icon={icon} />
      <span className="tab__label">{label}</span>
      {groupId && (editingGroupName && groupIndicatorHovered ? (
        <input
          type="text"
          className="tab__group-name-input"
          aria-label="Group name"
          value={groupNameDraft}
          maxLength={48}
          autoFocus
          draggable={false}
          onChange={(event) => onGroupNameDraftChange?.(event.currentTarget.value)}
          onBlur={onCommitGroupNameEdit}
          onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            } else if (event.key === "Escape") {
              event.preventDefault();
              onCancelGroupNameEdit?.();
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="tab__group-name"
          aria-label={`Rename ${groupName ?? "group"}`}
          aria-hidden={!groupIndicatorHovered}
          tabIndex={groupIndicatorHovered ? 0 : -1}
          title="Rename group"
          draggable={false}
          onClick={(event) => {
            event.stopPropagation();
            if (groupId) onStartGroupNameEdit?.(groupId, groupName ?? "");
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {groupName}
        </button>
      ))}
      <button
        type="button"
        className="tab__close"
        aria-label={`Close ${label}`}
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

/** Sidebar toggle (left rail column). */
export function SidebarToggle() {
  return (
    <button type="button" className="icon-btn topbar__cell topbar__sidebar--left" aria-label="Toggle left sidebar">
      <Glyph icon={PanelLeft} />
    </button>
  );
}

/** Search field displayed in the top bar while the results pane is open. */
interface SearchFieldProps {
  query: string;
  onQueryChange: (query: string) => void;
  onClose: () => void;
}

export function SearchField({ query, onQueryChange, onClose }: SearchFieldProps) {
  return (
    <div className="topbar__search-field">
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
      <button
        type="button"
        className="topbar__search-close"
        aria-label="Close search"
        title="Close search"
        onClick={onClose}
      >
        <Glyph icon={X} size={18} />
      </button>
    </div>
  );
}

/**
 * Tab strip with independent compact and expanded groups.
 * Group membership remains presentation state; note data and persistence are
 * deliberately kept in their existing application layers.
 */
export function TabStrip({
  noteLabel,
  otherTabs,
  showNoteTab,
  newTabs,
  activeTab,
  onSelectTab,
  onCloseTab,
  onNewTab,
  searchOpen,
  onOpenSearch,
  searchQuery,
  onSearchQueryChange,
  onCloseSearch,
}: TabStripProps) {
  const [groups, setGroups] = useState<TabGroup[]>([]);
  const [tabs, setTabs] = useState<TabItem[]>([
    ...(showNoteTab ? [{ id: "note", kind: "note", label: noteLabel, groupId: null }] : []),
    ...otherTabs.map((tab) => ({ id: tab.kind, kind: tab.kind, label: tab.label, groupId: null })),
    ...newTabs.map((tab) => ({ id: tab.id, kind: tab.kind ?? "new-tab", label: tab.label, groupId: null })),
  ]);
  const [contextMenu, setContextMenu] = useState<{
    tabId: string;
    left: number;
    top: number;
  } | null>(null);
  const [hoveredGroupTabId, setHoveredGroupTabId] = useState<string | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupNameDraft, setGroupNameDraft] = useState("");
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    position: DropPosition;
  } | null>(null);
  const [nextGroupNumber, setNextGroupNumber] = useState(1);
  const tabsRef = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);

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
    const incoming: TabItem[] = [
      ...(showNoteTab ? [{ id: "note", kind: "note", label: noteLabel, groupId: null }] : []),
      ...otherTabs.map((tab) => ({ id: tab.kind, kind: tab.kind, label: tab.label, groupId: null })),
      ...newTabs.map((tab) => ({ id: tab.id, kind: tab.kind ?? "new-tab", label: tab.label, groupId: null })),
    ];
    const incomingById = new Map(incoming.map((tab) => [tab.id, tab]));

    setTabs((current) => {
      const next = current
        .filter((tab) => incomingById.has(tab.id))
        .map((tab) => {
          const updated = incomingById.get(tab.id)!;
          return { ...tab, kind: updated.kind, label: updated.label };
        });
      const present = new Set(next.map((tab) => tab.id));
      for (const tab of incoming) {
        if (!present.has(tab.id)) next.push(tab);
      }
      const unchanged = next.length === current.length && next.every((tab, index) =>
        tab.id === current[index]?.id &&
        tab.kind === current[index]?.kind &&
        tab.label === current[index]?.label &&
        tab.groupId === current[index]?.groupId
      );
      return unchanged ? current : next;
    });
  }, [noteLabel, showNoteTab, otherTabs, newTabs]);

  useEffect(() => {
    const strip = tabsRef.current;
    const active = strip?.querySelector<HTMLElement>('[data-tab-id="' + activeTab + '"]');
    if (!strip || !active) return;

    const activeLeft = active.offsetLeft;
    const activeRight = activeLeft + active.offsetWidth;
    const visibleLeft = strip.scrollLeft;
    const visibleRight = visibleLeft + strip.clientWidth - 46;

    if (activeLeft < visibleLeft) {
      strip.scrollTo({ left: activeLeft, behavior: "smooth" });
    } else if (activeRight > visibleRight) {
      strip.scrollTo({ left: activeRight - (strip.clientWidth - 46), behavior: "smooth" });
    }
  }, [activeTab, newTabs.length, tabs.length]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setContextMenu(null);
      setDropTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!contextMenu) return undefined;

    const onPointerDownOutside = (event: PointerEvent) => {
      const menu = contextMenuRef.current;
      const target = event.target;
      if (menu && target instanceof Node && menu.contains(target)) return;
      setContextMenu(null);
    };

    document.addEventListener("pointerdown", onPointerDownOutside, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDownOutside, true);
    };
  }, [contextMenu]);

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
      GROUP_COLORS[nextGroupNumber % GROUP_COLORS.length] ??
      GROUP_COLORS[0]!;
    const newGroup: TabGroup = {
      id: groupId,
      name: "Group " + nextGroupNumber,
      color: palette,
      collapsed: false,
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
    setContextMenu(null);
  };

  const cycleGroupColor = (groupId: string) => {
    setGroups((current) =>
      current.map((group) => {
        if (group.id !== groupId) return group;
        const currentIndex = GROUP_COLORS.findIndex((color) => color === group.color);
        const nextPalette = GROUP_COLORS[(currentIndex + 1) % GROUP_COLORS.length] ?? GROUP_COLORS[0]!;
        return { ...group, color: nextPalette };
      }),
    );
    setContextMenu(null);
  };

  const createGroupFromTab = (tabId: string) => {
    const groupId = `group-new-${nextGroupNumber}`;
    const palette = GROUP_COLORS[nextGroupNumber % GROUP_COLORS.length] ?? GROUP_COLORS[0]!;
    const newGroup: TabGroup = {
      id: groupId,
      name: "Group " + nextGroupNumber,
      color: palette,
      collapsed: false,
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
    setContextMenu(null);
  };

  const handleContextMenu = (
    event: ReactMouseEvent<HTMLDivElement>,
    tabId: string,
  ) => {
    event.preventDefault();
    const bounds = tabsRef.current?.getBoundingClientRect();
    const menuWidth = Math.min(250, window.innerWidth - 16);
    const left = Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8));
    const top = Math.max(
      8,
      Math.min(bounds ? bounds.top + 46 : event.clientY, window.innerHeight - 180),
    );
    setContextMenu({ tabId, left, top });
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

  const startGroupNameEdit = (groupId: string, name: string) => {
    setGroupNameDraft(name);
    setEditingGroupId(groupId);
  };

  const commitGroupNameEdit = () => {
    if (!editingGroupId) return;
    const nextName = groupNameDraft.trim();
    if (nextName) {
      setGroups((current) =>
        current.map((group) =>
          group.id === editingGroupId ? { ...group, name: nextName } : group,
        ),
      );
    }
    setEditingGroupId(null);
  };

  const cancelGroupNameEdit = () => {
    setEditingGroupId(null);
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

  const contextTab = contextMenu
    ? tabs.find((tab) => tab.id === contextMenu.tabId)
    : undefined;

  // Position the guide against the first available action before the menu is painted.
  // This is essential for the one-action menu, which is much shorter than the
  // multi-section group menu and cannot use a fixed 42px starting offset.
  useLayoutEffect(() => {
    if (!contextMenu) return;

    const menu = contextMenuRef.current;
    const firstItem = menu?.querySelector<HTMLElement>(
      '[role="menuitem"]:not(:disabled)',
    );
    if (menu && firstItem) {
      updateTabMenuIndicatorPosition(menu, firstItem);
    }
  }, [contextMenu]);

  return (
    <div className="topbar__strip">
      {searchOpen ? (
        <SearchField
          query={searchQuery}
          onQueryChange={onSearchQueryChange}
          onClose={onCloseSearch}
        />
      ) : (
        <button
          type="button"
          className="icon-btn topbar__search"
          aria-label="Search"
          title="Search notes (Ctrl+K)"
          onClick={onOpenSearch}
        >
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
                active={tab.id === activeTab}
                onSelect={tab.kind === "note" || tab.kind === "new-tab" || tab.kind === "settings" ? () => onSelectTab(tab.id) : undefined}
                onClose={tab.kind === "note" || tab.kind === "new-tab" || tab.kind === "settings" ? () => onCloseTab(tab.id) : undefined}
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
              style={
                {
                  "--group-color": group.color,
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
              onMouseMove={(event) => {
                const target = event.target instanceof Element
                  ? event.target.closest<HTMLElement>(".tab--grouped")
                  : null;
                if (!target) {
                  if (editingGroupId === group.id) commitGroupNameEdit();
                  setHoveredGroupTabId(null);
                  return;
                }

                const targetTabId = target.dataset.tabId ?? null;
                const bounds = target.getBoundingClientRect();
                const withinIndicator =
                  event.clientY >= bounds.top &&
                  event.clientY <= bounds.top + 6 &&
                  event.clientX >= bounds.left + 12 &&
                  event.clientX <= bounds.right - 12;
                const stayingInsideExpandedTab =
                  hoveredGroupTabId === targetTabId &&
                  event.clientY >= bounds.top &&
                  event.clientY <= bounds.bottom &&
                  event.clientX >= bounds.left &&
                  event.clientX <= bounds.right;

                if (withinIndicator || stayingInsideExpandedTab) {
                  setHoveredGroupTabId(targetTabId);
                } else {
                  if (editingGroupId === group.id) commitGroupNameEdit();
                  setHoveredGroupTabId(null);
                }
              }}
              onMouseLeave={() => {
                if (editingGroupId === group.id) commitGroupNameEdit();
                setHoveredGroupTabId(null);
              }}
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
                        item.id === group.id ? { ...item, collapsed: false } : item,
                      ),
                    )
                  }
                >
                  <Glyph icon={ChevronRight} size={16} />
                </button>
              ) : (
                <div className="tab-group__tabs">
                  {members.map((tab) => (
                    <Tab
                      key={tab.id}
                      {...tab}
                      active={tab.id === activeTab}
                      onSelect={tab.kind === "note" || tab.kind === "new-tab" || tab.kind === "settings" ? () => onSelectTab(tab.id) : undefined}
                      onClose={tab.kind === "note" || tab.kind === "new-tab" || tab.kind === "settings" ? () => onCloseTab(tab.id) : undefined}
                      contextMenuOpen={contextMenu?.tabId === tab.id}
                      dragged={draggedTabId === tab.id}
                      dropPosition={dropTarget?.id === tab.id ? dropTarget.position : null}
                      groupName={group.name}
                      groupIndicatorHovered={hoveredGroupTabId === tab.id}
                      editingGroupName={editingGroupId === group.id}
                      groupNameDraft={groupNameDraft}
                      onGroupNameDraftChange={setGroupNameDraft}
                      onStartGroupNameEdit={startGroupNameEdit}
                      onCommitGroupNameEdit={commitGroupNameEdit}
                      onCancelGroupNameEdit={cancelGroupNameEdit}
                      onContextMenu={handleContextMenu}
                      onDragStart={handleDragStart}
                      onDragOverTab={handleDragOverTab}
                      onDropOnTab={dropTabOnTab}
                      onDragEnd={handleDragEnd}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {contextMenu && contextTab && (
          <div
            ref={contextMenuRef}
            className="tabs__context-menu"
            role="menu"
            style={{ left: contextMenu.left, top: contextMenu.top }}
            onPointerMove={(event) =>
              updateTabMenuIndicatorPosition(event.currentTarget, event.target)
            }
            onFocusCapture={(event) =>
              updateTabMenuIndicatorPosition(event.currentTarget, event.target)
            }
          >
            {contextTab.groupId && (() => {
              const group = groups.find((item) => item.id === contextTab.groupId);
              if (!group) return null;
              return (
                <>
                  <div className="tabs__context-menu__heading">GROUP</div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHoveredGroupTabId(contextTab.id);
                      startGroupNameEdit(group.id, group.name);
                      setContextMenu(null);
                    }}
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
                  {!group.collapsed && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setGroups((current) =>
                          current.map((item) =>
                            item.id === group.id ? { ...item, collapsed: true } : item,
                          ),
                        );
                        setContextMenu(null);
                      }}
                    >
                      Collapse group
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => ungroup(group.id)}
                  >
                    Ungroup tabs
                  </button>
                </>
              );
            })()}
            {groups.some((group) => group.id !== contextTab.groupId) && (
              <div className="tabs__context-menu__separator" />
            )}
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
              <>
                <div className="tabs__context-menu__separator" />
                <div className="tabs__context-menu__heading">TAB</div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => moveTabToGroup(contextTab.id, null)}
                >
                  Remove from {groups.find((group) => group.id === contextTab.groupId)?.name ?? "group"}
                </button>
              </>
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

/** Right sidebar toggle (right rail column). */
export function RightSidebarToggle() {
  return (
    <button type="button" className="icon-btn topbar__cell topbar__sidebar--right" aria-label="Toggle right sidebar">
      <Glyph icon={PanelRight} />
    </button>
  );
}

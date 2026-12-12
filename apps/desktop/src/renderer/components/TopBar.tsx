import { useEffect, useRef, useState } from "react";
import type { CSSProperties, DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from "react";
import { Calendar, ChevronDown, ChevronRight, File, GalleryVerticalEnd, LayoutDashboard, PanelLeft, PanelRight, Plus, Search, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Glyph } from "./Glyph";

interface TabProps {
  id: string;
  kind: string;
  label: string;
  active?: boolean;
  groupId: string | null;
  groupAccent?: string;
  onContextMenu: (event: ReactMouseEvent<HTMLDivElement>, tabId: string) => void;
  onDragStart: (event: ReactDragEvent<HTMLDivElement>, tabId: string) => void;
  onDrop: (event: ReactDragEvent<HTMLDivElement>, targetGroupId: string | null) => void;
}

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
}

interface TabStripProps {
  noteLabel: string;
}

const GROUP_PALETTES = [
  { color: "#6d6ff4", accent: "#73df98", collapseColor: "#f18d72" },
  { color: "#b86b4e", accent: "#f0b37e", collapseColor: "#8e4d3a" },
  { color: "#287e78", accent: "#70d6bc", collapseColor: "#1d625e" },
  { color: "#5876c9", accent: "#a7bdff", collapseColor: "#405da9" },
  { color: "#9463b7", accent: "#d7a4ed", collapseColor: "#71458f" },
] as const;

function Tab({
  id,
  kind,
  label,
  active = false,
  groupId,
  groupAccent,
  onContextMenu,
  onDragStart,
  onDrop,
}: TabProps) {
  const icon: LucideIcon =
    kind === "calendar" ? Calendar : kind === "canvas" ? LayoutDashboard : File;
  const className = [
    "tab",
    active ? "tab--active" : "",
    groupId ? "tab--grouped" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={className}
      data-tab-id={id}
      role="tab"
      aria-selected={active}
      draggable
      style={groupAccent ? ({ "--group-accent": groupAccent } as CSSProperties) : undefined}
      onContextMenu={(event) => onContextMenu(event, id)}
      onDragStart={(event) => onDragStart(event, id)}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDrop={(event) => onDrop(event, groupId)}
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

/** Sidebar toggle (left rail column). */
export function SidebarToggle() {
  return (
    <button type="button" className="icon-btn topbar__cell topbar__sidebar--left" aria-label="Toggle left sidebar">
      <Glyph icon={PanelLeft} />
    </button>
  );
}

/**
 * Tab strip with local tab-group controls. Group membership is presentation
 * state for the shell; note content and persistence stay in their existing
 * application layers.
 */
export function TabStrip({ noteLabel, otherTabs }: TabStripProps & {
  otherTabs: readonly { kind: string; label: string }[];
}) {
  const [groups, setGroups] = useState<TabGroup[]>([
    {
      id: "group-work",
      name: "Group Name",
      ...(GROUP_PALETTES[0] ?? { color: "#6d6ff4", accent: "#73df98", collapseColor: "#f18d72" }),
      collapsed: false,
    },
  ]);
  const [tabs, setTabs] = useState<TabItem[]>([
    { id: "note", kind: "note", label: noteLabel, groupId: "group-work" },
    ...otherTabs.map((tab, index) => ({
      id: tab.kind,
      kind: tab.kind,
      label: tab.label,
      groupId: index === 0 ? "group-work" : null,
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
  const [nextGroupNumber, setNextGroupNumber] = useState(1);
  const tabsRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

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

  const moveTabToGroup = (tabId: string, targetGroupId: string | null) => {
    const source = tabs.find((tab) => tab.id === tabId);
    if (!source || source.groupId === targetGroupId) return;

    setTabs((current) =>
      current.map((tab) => (tab.id === tabId ? { ...tab, groupId: targetGroupId } : tab)),
    );

    if (
      source.groupId &&
      !tabs.some((tab) => tab.id !== tabId && tab.groupId === source.groupId)
    ) {
      setGroups((current) => current.filter((group) => group.id !== source.groupId));
    }
    if (targetGroupId) {
      setGroups((current) =>
        current.map((group) =>
          group.id === targetGroupId ? { ...group, collapsed: false } : group,
        ),
      );
    }
    setContextMenu(null);
  };

  const ungroup = (groupId: string) => {
    setTabs((current) =>
      current.map((tab) => (tab.groupId === groupId ? { ...tab, groupId: null } : tab)),
    );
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
    };
    setNextGroupNumber((current) => current + 1);
    setGroups((current) => [...current, newGroup]);
    moveTabToGroup(tabId, groupId);
    setRenameValue(newGroup.name);
    setRenamingGroup(groupId);
    setOpenGroupMenu(null);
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
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", tabId);
  };

  const handleDrop = (
    event: ReactDragEvent<HTMLDivElement>,
    targetGroupId: string | null,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const tabId = event.dataTransfer.getData("text/plain") || draggedTabId;
    if (tabId) moveTabToGroup(tabId, targetGroupId);
    setDraggedTabId(null);
  };

  const contextTab = contextMenu
    ? tabs.find((tab) => tab.id === contextMenu.tabId)
    : undefined;

  return (
    <div className="topbar__strip">
      <button type="button" className="icon-btn topbar__search" aria-label="Search">
        <Glyph icon={Search} />
      </button>
      <div className="tabs" role="tablist" ref={tabsRef}>
        {groups.map((group) => {
          const members = tabs.filter((tab) => tab.groupId === group.id);
          if (members.length === 0) return null;
          return (
            <div
              className="tab-group"
              key={group.id}
              data-group-id={group.id}
              style={
                {
                  "--group-color": group.color,
                  "--group-accent": group.accent,
                  "--group-collapse-color": group.collapseColor,
                } as CSSProperties
              }
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => handleDrop(event, group.id)}
            >
              <div className="tab-group__header">
                <button
                  type="button"
                  className="tab-group__collapse"
                  aria-label={group.collapsed ? `Expand ${group.name}` : `Collapse ${group.name}`}
                  aria-expanded={!group.collapsed}
                  onClick={() =>
                    setGroups((current) =>
                      current.map((item) =>
                        item.id === group.id ? { ...item, collapsed: !item.collapsed } : item,
                      ),
                    )
                  }
                >
                  <Glyph icon={group.collapsed ? ChevronRight : ChevronDown} size={16} />
                </button>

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
                </div>
              </div>

              {!group.collapsed && (
                <div className="tab-group__tabs">
                  {members.map((tab) => (
                    <Tab
                      key={tab.id}
                      {...tab}
                      active={tab.id === "note"}
                      groupAccent={group.accent}
                      onContextMenu={handleContextMenu}
                      onDragStart={handleDragStart}
                      onDrop={handleDrop}
                    />
                  ))}
                </div>
              )}

              {openGroupMenu === group.id && (
                <div className="tab-group__menu" role="menu">
                  <button type="button" role="menuitem" onClick={() => beginRename(group)}>
                    Rename group
                  </button>
                  <button type="button" role="menuitem" onClick={() => cycleGroupColor(group.id)}>
                    Change group color
                  </button>
                  <button type="button" role="menuitem" onClick={() => ungroup(group.id)}>
                    Ungroup tabs
                  </button>
                </div>
              )}
            </div>
          );
        })}

        <div
          className="tabs__loose"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => handleDrop(event, null)}
        >
          {tabs
            .filter((tab) => tab.groupId === null)
            .map((tab) => (
              <Tab
                key={tab.id}
                {...tab}
                active={tab.id === "note"}
                onContextMenu={handleContextMenu}
                onDragStart={handleDragStart}
                onDrop={handleDrop}
              />
            ))}
        </div>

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

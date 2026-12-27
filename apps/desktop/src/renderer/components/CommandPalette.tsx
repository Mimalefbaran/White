import { useState, type KeyboardEvent } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  FileText,
  Filter,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Highlighter,
  History,
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Search,
  Strikethrough,
  Underline,
  Undo2,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { SearchFilter } from "./SearchPanel";
import { Glyph } from "./Glyph";

export type SoftwareCommandId =
  | "search"
  | "bold"
  | "italic"
  | "underline"
  | "strikethrough"
  | "highlight"
  | "inline-code"
  | "heading-1"
  | "heading-2"
  | "heading-3"
  | "heading-4"
  | "heading-5"
  | "heading-6"
  | "blockquote"
  | "bullet-list"
  | "numbered-list"
  | "checklist"
  | "align-left"
  | "align-center"
  | "align-right"
  | "align-justify"
  | "drop-cap"
  | "divider"
  | "undo"
  | "redo";

interface SoftwareCommand {
  id: SoftwareCommandId;
  label: string;
  description: string;
  shortcut?: string;
  icon: LucideIcon;
  keywords: readonly string[];
}

const COMMANDS: readonly SoftwareCommand[] = [
  {
    id: "search",
    label: "Search notes",
    description: "Find a note by title or content",
    shortcut: "Ctrl / ⌘ K",
    icon: Search,
    keywords: ["find", "notes", "content", "global search"],
  },
  {
    id: "bold",
    label: "Bold",
    description: "Make the selected text bold",
    shortcut: "Ctrl / ⌘ B",
    icon: Bold,
    keywords: ["strong", "format", "weight", "b"],
  },
  {
    id: "italic",
    label: "Italic",
    description: "Italicize the selected text",
    shortcut: "Ctrl / ⌘ I",
    icon: Italic,
    keywords: ["emphasis", "slanted", "i"],
  },
  {
    id: "underline",
    label: "Underline",
    description: "Underline the selected text",
    shortcut: "Ctrl / ⌘ U",
    icon: Underline,
    keywords: ["decoration", "u"],
  },
  {
    id: "strikethrough",
    label: "Strikethrough",
    description: "Draw a line through the selected text",
    icon: Strikethrough,
    keywords: ["strike", "delete", "cross out"],
  },
  {
    id: "highlight",
    label: "Highlight",
    description: "Highlight the selected text",
    icon: Highlighter,
    keywords: ["marker", "background", "emphasis"],
  },
  {
    id: "inline-code",
    label: "Inline code",
    description: "Format the selection as inline code",
    icon: Code,
    keywords: ["code", "monospace", "programming"],
  },
  {
    id: "heading-1",
    label: "Heading 1",
    description: "Turn the current block into a level 1 heading",
    icon: Heading1,
    keywords: ["h1", "title", "large heading"],
  },
  {
    id: "heading-2",
    label: "Heading 2",
    description: "Turn the current block into a level 2 heading",
    icon: Heading2,
    keywords: ["h2", "section", "subheading"],
  },
  {
    id: "heading-3",
    label: "Heading 3",
    description: "Turn the current block into a level 3 heading",
    icon: Heading3,
    keywords: ["h3", "subsection"],
  },
  {
    id: "heading-4",
    label: "Heading 4",
    description: "Turn the current block into a level 4 heading",
    icon: Heading4,
    keywords: ["h4", "small heading"],
  },
  {
    id: "heading-5",
    label: "Heading 5",
    description: "Turn the current block into a level 5 heading",
    icon: Heading5,
    keywords: ["h5"],
  },
  {
    id: "heading-6",
    label: "Heading 6",
    description: "Turn the current block into a level 6 heading",
    icon: Heading6,
    keywords: ["h6"],
  },
  {
    id: "blockquote",
    label: "Blockquote",
    description: "Wrap the current block in a quotation",
    icon: Quote,
    keywords: ["quote", "citation", "quotation"],
  },
  {
    id: "bullet-list",
    label: "Bulleted list",
    description: "Create or toggle a bulleted list",
    icon: List,
    keywords: ["unordered list", "bullets", "ul"],
  },
  {
    id: "numbered-list",
    label: "Numbered list",
    description: "Create or toggle a numbered list",
    icon: ListOrdered,
    keywords: ["ordered list", "numbering", "ol"],
  },
  {
    id: "checklist",
    label: "Checklist",
    description: "Create or toggle a task checklist",
    icon: ListChecks,
    keywords: ["todo", "tasks", "to-do", "checkbox"],
  },
  {
    id: "align-left",
    label: "Align left",
    description: "Align the current block to the left",
    icon: AlignLeft,
    keywords: ["left alignment", "text alignment"],
  },
  {
    id: "align-center",
    label: "Align center",
    description: "Center-align the current block",
    icon: AlignCenter,
    keywords: ["center alignment", "text alignment"],
  },
  {
    id: "align-right",
    label: "Align right",
    description: "Align the current block to the right",
    icon: AlignRight,
    keywords: ["right alignment", "text alignment"],
  },
  {
    id: "align-justify",
    label: "Justify",
    description: "Justify the current block",
    icon: AlignJustify,
    keywords: ["justify alignment", "text alignment", "full justify"],
  },
  {
    id: "drop-cap",
    label: "Drop cap",
    description: "Emphasize the first letter of the current paragraph",
    icon: Heading1,
    keywords: ["initial", "large first letter", "decorative"],
  },
  {
    id: "divider",
    label: "Insert divider",
    description: "Add a horizontal divider to the note",
    icon: Minus,
    keywords: ["horizontal rule", "separator", "line", "hr"],
  },
  {
    id: "undo",
    label: "Undo",
    description: "Undo the last edit",
    shortcut: "Ctrl / ⌘ Z",
    icon: Undo2,
    keywords: ["revert", "back", "history"],
  },
  {
    id: "redo",
    label: "Redo",
    description: "Redo the last undone edit",
    shortcut: "Ctrl / ⌘ Shift Z",
    icon: Redo2,
    keywords: ["repeat", "restore", "history"],
  },
];

const QUICK_ACTION_IDS: readonly SoftwareCommandId[] = [
  "bold",
  "italic",
  "underline",
  "highlight",
  "checklist",
  "divider",
  "undo",
  "redo",
];

const QUICK_NAVIGATION = [
  {
    id: "all-notes",
    label: "Search all notes",
    description: "Find a note by title or content",
    icon: Search,
  },
  {
    id: "current-note",
    label: "Current note",
    description: "Return to the note you're editing",
    icon: FileText,
  },
] as const;

const FILTERS: readonly { id: SearchFilter; label: string }[] = [
  { id: "all", label: "All results" },
  { id: "pages", label: "Pages" },
  { id: "canvases", label: "Canvases" },
];

interface PaletteSelection {
  key: string;
  run: () => void;
}

interface CommandPaletteProps {
  initialQuery?: string;
  recentSearches: readonly string[];
  activeFilter: SearchFilter;
  onClose: () => void;
  onRun: (command: SoftwareCommandId) => void;
  onSearch: (query: string) => void;
  onFocusNote: () => void;
  onFilterChange: (filter: SearchFilter) => void;
}

/** Search launcher with recent searches, app navigation and editing actions. */
export function CommandPalette({
  initialQuery = "/",
  recentSearches,
  activeFilter,
  onClose,
  onRun,
  onSearch,
  onFocusNote,
  onFilterChange,
}: CommandPaletteProps) {
  const [query, setQuery] = useState(initialQuery);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [filterOpen, setFilterOpen] = useState(false);
  const trimmedQuery = query.trim();
  const isCommandMode = trimmedQuery.startsWith("/");
  const isSearchIntent = trimmedQuery.length > 0 && !isCommandMode;
  const filterTerm = (isCommandMode ? trimmedQuery.slice(1).trim() : trimmedQuery)
    .toLocaleLowerCase();

  const matchesFilter = (value: string) =>
    !filterTerm || value.toLocaleLowerCase().includes(filterTerm);

  const visibleRecentSearches = isCommandMode
    ? []
    : recentSearches.filter(matchesFilter);

  const visibleNavigation = isCommandMode
    ? []
    : QUICK_NAVIGATION.filter((item) =>
        matchesFilter(item.label + " " + item.description),
      );

  const visibleCommands = (isCommandMode
    ? COMMANDS
    : COMMANDS.filter((command) => QUICK_ACTION_IDS.includes(command.id)))
    .filter((command) =>
      matchesFilter([
        command.id,
        command.label,
        command.description,
        ...command.keywords,
      ].join(" ")),
    );

  const selections: PaletteSelection[] = [
    ...visibleRecentSearches.map((search): PaletteSelection => ({
      key: "recent:" + search,
      run: () => onSearch(search),
    })),
    ...visibleNavigation.map((item): PaletteSelection => ({
      key: "navigation:" + item.id,
      run: () => item.id === "all-notes" ? onSearch("") : onFocusNote(),
    })),
    ...visibleCommands.map((command): PaletteSelection => ({
      key: "command:" + command.id,
      run: () => onRun(command.id),
    })),
    ...(isSearchIntent
      ? [{ key: "search-query", run: () => onSearch(trimmedQuery) }]
      : []),
  ];

  const selectionIndex = (key: string) =>
    selections.findIndex((selection) => selection.key === key);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (filterOpen) {
        setFilterOpen(false);
      } else {
        onClose();
      }
      return;
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (selections.length === 0) return;
      setActiveIndex((current) => {
        const delta = event.key === "ArrowDown" ? 1 : -1;
        if (current < 0) return delta > 0 ? 0 : selections.length - 1;
        return (current + delta + selections.length) % selections.length;
      });
      return;
    }

    if (event.key === "Enter") {
      if (activeIndex >= 0 && selections[activeIndex]) {
        event.preventDefault();
        selections[activeIndex]!.run();
      } else if (isCommandMode && visibleCommands[0]) {
        event.preventDefault();
        onRun(visibleCommands[0].id);
      } else if (isSearchIntent) {
        event.preventDefault();
        onSearch(trimmedQuery);
      }
    }
  };

  return (
    <div
      className="command-palette__backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Search and quick actions"
      >
        <div className="command-palette__search">
          <Glyph icon={Search} size={18} />
          <input
            className="command-palette__input"
            dir="auto"
            type="text"
            maxLength={200}
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(-1);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search notes and actions…"
            aria-label="Search notes and actions"
            autoComplete="off"
            spellCheck={false}
          />
          {query.length > 0 && (
            <button
              type="button"
              className="command-palette__clear"
              aria-label="Clear search"
              title="Clear search"
              onClick={() => {
                setQuery("");
                setActiveIndex(-1);
              }}
            >
              <Glyph icon={X} size={17} />
            </button>
          )}
          <div className="command-palette__filter-wrap">
            <button
              type="button"
              className={filterOpen || activeFilter !== "all"
                ? "command-palette__filter command-palette__filter--active"
                : "command-palette__filter"}
              aria-label="Filter search results"
              aria-haspopup="menu"
              aria-expanded={filterOpen}
              title="Filter search results"
              onClick={() => setFilterOpen((open) => !open)}
            >
              <Glyph icon={Filter} size={17} />
            </button>
            {filterOpen && (
              <div className="command-palette__filter-menu" role="menu" aria-label="Search filters">
                {FILTERS.map((filter) => (
                  <button
                    key={filter.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={activeFilter === filter.id}
                    className={activeFilter === filter.id
                      ? "command-palette__filter-option command-palette__filter-option--active"
                      : "command-palette__filter-option"}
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
        </div>

        <div className="command-palette__content" role="listbox" aria-label="Search suggestions and actions">
          {visibleRecentSearches.length > 0 && (
            <section className="command-palette__section" aria-label="Recent searches">
              <h2 className="command-palette__section-title">Recent Searches</h2>
              <div className="command-palette__recent-list">
                {visibleRecentSearches.map((search) => {
                  const key = "recent:" + search;
                  const index = selectionIndex(key);
                  return (
                    <button
                      key={search}
                      type="button"
                      role="option"
                      aria-selected={activeIndex === index}
                      className={activeIndex === index
                        ? "command-palette__recent-item command-palette__recent-item--active"
                        : "command-palette__recent-item"}
                      data-palette-recent-search={search}
                      dir="auto"
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => onSearch(search)}
                    >
                      <Glyph icon={History} size={15} />
                      <span>{search}</span>
                      <span className="command-palette__enter" aria-hidden="true">↵</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {visibleNavigation.length > 0 && (
            <section className="command-palette__section" aria-label="Quick navigation">
              <h2 className="command-palette__section-title">Quick Navigation</h2>
              <div className="command-palette__navigation">
                {visibleNavigation.map((item) => {
                  const Icon = item.icon;
                  const key = "navigation:" + item.id;
                  const index = selectionIndex(key);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={activeIndex === index}
                      className={activeIndex === index
                        ? "command-palette__navigation-item command-palette__navigation-item--active"
                        : "command-palette__navigation-item"}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => item.id === "all-notes" ? onSearch("") : onFocusNote()}
                    >
                      <Glyph icon={Icon} size={15} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {visibleCommands.length > 0 && (
            <section className="command-palette__section" aria-label={isCommandMode ? "Commands" : "Quick actions"}>
              <h2 className="command-palette__section-title">
                {isCommandMode ? "Available Commands" : "Quick Actions"}
                {isCommandMode && <span className="command-palette__count">{visibleCommands.length} commands</span>}
              </h2>
              <div className="command-palette__items">
                {visibleCommands.map((command, index) => {
                  const Icon = command.icon;
                  const key = "command:" + command.id;
                  const selectedIndex = selectionIndex(key);
                  const active = activeIndex === selectedIndex;
                  return (
                    <button
                      key={command.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      aria-posinset={index + 1}
                      aria-setsize={visibleCommands.length}
                      data-command={command.id}
                      className={active
                        ? "command-palette__item command-palette__item--active"
                        : "command-palette__item"}
                      onMouseEnter={() => setActiveIndex(selectedIndex)}
                      onClick={() => onRun(command.id)}
                    >
                      <span className="command-palette__icon">
                        <Glyph icon={Icon} size={16} />
                      </span>
                      <span className="command-palette__copy">
                        <span className="command-palette__label">{command.label}</span>
                        <span className="command-palette__description">{command.description}</span>
                      </span>
                      {command.shortcut && <kbd className="command-palette__shortcut">{command.shortcut}</kbd>}
                      <span className="command-palette__enter" aria-hidden="true">↵</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {isSearchIntent && (
            <button
              type="button"
              role="option"
              aria-selected={activeIndex === selectionIndex("search-query")}
              className={activeIndex === selectionIndex("search-query")
                ? "command-palette__search-suggestion command-palette__search-suggestion--active"
                : "command-palette__search-suggestion"}
              onMouseEnter={() => setActiveIndex(selectionIndex("search-query"))}
              onClick={() => onSearch(trimmedQuery)}
            >
              <Glyph icon={Search} size={16} />
              <span>Search all notes for <strong>“{trimmedQuery}”</strong></span>
              <kbd>↵</kbd>
            </button>
          )}

          {filterTerm.length > 0 &&
            visibleRecentSearches.length === 0 &&
            visibleNavigation.length === 0 &&
            visibleCommands.length === 0 && (
              <p className="command-palette__empty">
                No matching shortcuts. Press Enter to search all notes.
              </p>
            )}
        </div>

        <footer className="command-palette__footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> To navigate</span>
          <span><kbd>↵</kbd> To select</span>
          <span><kbd>Esc</kbd> To close</span>
        </footer>
      </section>
    </div>
  );
}

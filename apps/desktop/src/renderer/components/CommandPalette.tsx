import { useMemo, useState, type KeyboardEvent } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  Command as CommandIcon,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Highlighter,
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Scan,
  Search,
  Strikethrough,
  Underline,
  Undo2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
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

interface CommandPaletteProps {
  onClose: () => void;
  onRun: (command: SoftwareCommandId) => void;
  onSearch: (query: string) => void;
}

/** Slash-triggered commands with a direct route into full-screen text search. */
export function CommandPalette({ onClose, onRun, onSearch }: CommandPaletteProps) {
  const [query, setQuery] = useState("/");
  const [activeIndex, setActiveIndex] = useState(0);
  const trimmedQuery = query.trim();
  const commandQuery = trimmedQuery.startsWith("/")
    ? trimmedQuery.slice(1).trim().toLocaleLowerCase()
    : trimmedQuery.toLocaleLowerCase();

  const filteredCommands = useMemo(() => {
    if (!commandQuery) return COMMANDS;
    return COMMANDS.filter((command) =>
      [
        command.id,
        command.label,
        command.description,
        ...command.keywords,
      ].join(" ").toLocaleLowerCase().includes(commandQuery),
    );
  }, [commandQuery]);

  const isSearchIntent = trimmedQuery.length > 0 && !trimmedQuery.startsWith("/");

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => {
        if (filteredCommands.length === 0) return 0;
        const delta = event.key === "ArrowDown" ? 1 : -1;
        return (current + delta + filteredCommands.length) % filteredCommands.length;
      });
      return;
    }
    if (event.key === "Enter") {
      if (isSearchIntent) {
        event.preventDefault();
        onSearch(trimmedQuery);
      } else if (filteredCommands[activeIndex]) {
        event.preventDefault();
        onRun(filteredCommands[activeIndex].id);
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
        aria-label="Software commands"
      >
        <div className="command-palette__search">
          <button
            type="button"
            className={isSearchIntent ? "command-palette__mode command-palette__mode--search" : "command-palette__mode"}
            aria-label={isSearchIntent ? "Search all notes" : "Command mode"}
            title={isSearchIntent ? "Open full-screen search" : "Commands"}
            disabled={!isSearchIntent}
            onClick={() => onSearch(trimmedQuery)}
          >
            <Glyph icon={isSearchIntent ? Scan : CommandIcon} size={17} />
          </button>
          <input
            className="command-palette__input"
            type="text"
            maxLength={200}
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Type / to filter commands, or text to search…"
            aria-label="Filter commands or search text"
            autoComplete="off"
            spellCheck={false}
          />
        </div>

        <div className="command-palette__heading">
          {isSearchIntent ? "TEXT SEARCH" : "AVAILABLE COMMANDS"}
          {!isSearchIntent && <span className="command-palette__count">{filteredCommands.length} commands</span>}
        </div>
        <div className="command-palette__items" role="listbox" aria-label="Commands">
          {filteredCommands.map((command, index) => {
            const Icon = command.icon;
            const active = activeIndex === index;
            return (
              <button
                key={command.id}
                type="button"
                role="option"
                aria-selected={active}
                aria-posinset={index + 1}
                aria-setsize={filteredCommands.length}
                data-command={command.id}
                className={active ? "command-palette__item command-palette__item--active" : "command-palette__item"}
                style={{ animationDelay: index * 24 + "ms" }}
                onMouseEnter={() => setActiveIndex(index)}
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
          {isSearchIntent && (
            <button
              type="button"
              className="command-palette__search-suggestion"
              onClick={() => onSearch(trimmedQuery)}
            >
              <Glyph icon={Scan} size={16} />
              <span>Search all notes for <strong>“{trimmedQuery}”</strong></span>
              <kbd>↵</kbd>
            </button>
          )}
          {filteredCommands.length === 0 && (
            <p className="command-palette__empty">
              {isSearchIntent ? "No matching commands. Press Enter to search notes." : "No matching commands"}
            </p>
          )}
        </div>
        <footer className="command-palette__footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
          <span><kbd>↵</kbd> Run command</span>
          <span><kbd>Esc</kbd> Close</span>
        </footer>
      </section>
    </div>
  );
}

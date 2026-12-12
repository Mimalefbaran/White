import { useMemo, useState, type KeyboardEvent } from "react";
import { Bold, Minus, Redo2, Search, Undo2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Glyph } from "./Glyph";

export type SoftwareCommandId = "search" | "bold" | "undo" | "redo" | "divider";

interface SoftwareCommand {
  id: SoftwareCommandId;
  label: string;
  description: string;
  shortcut?: string;
  icon: LucideIcon;
}

const COMMANDS: readonly SoftwareCommand[] = [
  {
    id: "search",
    label: "Search notes",
    description: "Find a note by title or content",
    shortcut: "Ctrl / ⌘ K",
    icon: Search,
  },
  {
    id: "bold",
    label: "Toggle bold",
    description: "Format the selected text",
    shortcut: "Ctrl / ⌘ B",
    icon: Bold,
  },
  {
    id: "undo",
    label: "Undo",
    description: "Undo the last edit",
    shortcut: "Ctrl / ⌘ Z",
    icon: Undo2,
  },
  {
    id: "redo",
    label: "Redo",
    description: "Redo the last undone edit",
    shortcut: "Ctrl / ⌘ Shift Z",
    icon: Redo2,
  },
  {
    id: "divider",
    label: "Insert divider",
    description: "Add a horizontal divider to the note",
    icon: Minus,
  },
];

interface CommandPaletteProps {
  onClose: () => void;
  onRun: (command: SoftwareCommandId) => void;
}

/** Slash-triggered command menu for the commands that are currently available. */
export function CommandPalette({ onClose, onRun }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const filteredCommands = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return COMMANDS;
    return COMMANDS.filter((command) =>
      (command.label + " " + command.description).toLocaleLowerCase().includes(normalized),
    );
  }, [query]);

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
    if (event.key === "Enter" && filteredCommands[activeIndex]) {
      event.preventDefault();
      onRun(filteredCommands[activeIndex].id);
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
        <label className="command-palette__search">
          <span className="command-palette__slash" aria-hidden="true">/</span>
          <input
            className="command-palette__input"
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Type a command…"
            aria-label="Filter commands"
            autoComplete="off"
            spellCheck={false}
          />
        </label>

        <div className="command-palette__heading">AVAILABLE COMMANDS</div>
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
          {filteredCommands.length === 0 && (
            <p className="command-palette__empty">No matching commands</p>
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

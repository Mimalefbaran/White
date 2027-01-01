import { CalendarDays, ChevronDown, CornerUpLeft, Filter, MessageCircle, Search, SlidersHorizontal, Sparkles, X, Zap, BookOpen, Dna, PenLine } from "lucide-react";
import { Glyph } from "./Glyph";
import type { SearchFilter } from "./SearchPanel";

export type SoftwareCommandId =
  | "search" | "bold" | "italic" | "underline" | "strikethrough"
  | "highlight" | "inline-code" | "heading-1" | "heading-2" | "heading-3"
  | "heading-4" | "heading-5" | "heading-6" | "blockquote" | "bullet-list"
  | "numbered-list" | "checklist" | "align-left" | "align-center"
  | "align-right" | "align-justify" | "drop-cap" | "divider" | "undo" | "redo";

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

const assistants = [
  { icon: Sparkles, name: "New programming learning assistant", model: "gpt-4o-mini", time: "", kind: "open" },
  { icon: BookOpen, name: "New communication assistant", model: "Llama 3.1 8B", time: "3 minutes ago" },
  { icon: Dna, name: "Science & technology new assistant", model: "Gemma2 9B", time: "1 hour ago" },
  { icon: PenLine, name: "User experience new design assistant", model: "DeepSeek v2 16B", time: "Aug 3, 2024" },
];

const topics = [
  ["Beginner resistance new training plan", "1 hour ago"],
  ["Merchant new management platform", "Aug 3, 2024"],
  ["Cash flow management new insights", "Jul 8, 2024"],
  ["Weather new data preference choice", "Mar 17, 2024"],
] as const;

function HighlightNew({ children }: { children: string }) {
  const parts = children.split(/(new)/giu);
  return <>{parts.map((part, index) => part.toLocaleLowerCase() === "new"
    ? <mark key={index}>{part}</mark>
    : <span key={index}>{part}</span>)}</>;
}

/** Static visual mock of the assistant and topic search palette. */
export function CommandPalette({ onClose }: CommandPaletteProps) {
  return (
    <div className="command-palette__backdrop" role="presentation">
      <section className="command-palette" role="dialog" aria-modal="true" aria-label="Search assistants and topics">
        <header className="command-palette__search">
          <Search size={19} strokeWidth={1.8} aria-hidden="true" />
          <div className="command-palette__query"><strong>New</strong><span>programming learning assistant</span></div>
          <button type="button" className="command-palette__close" aria-label="Close" onClick={onClose}><X size={16} /></button>
          <button type="button" className="command-palette__menu" aria-label="More options"><SlidersHorizontal size={16} /></button>
        </header>

        <div className="command-palette__filters" aria-label="Search filters">
          <button type="button"><SlidersHorizontal size={15} /><span>Sort</span><ChevronDown size={14} /></button>
          <button type="button"><MessageCircle size={16} /><span>Assistants</span><ChevronDown size={14} /></button>
          <button type="button"><Zap size={15} /><span>Models</span><ChevronDown size={14} /></button>
          <button type="button"><CalendarDays size={16} /><span>Date</span><ChevronDown size={14} /></button>
        </div>

        <div className="command-palette__content">
          <section className="command-palette__section">
            <h2 className="command-palette__section-title">Assistants <ChevronDown size={15} /></h2>
            <div className="command-palette__items">
              {assistants.map((item) => {
                const Icon = item.icon;
                return <div className="command-palette__item" key={item.name}>
                  <Icon className="command-palette__item-icon" size={17} strokeWidth={1.8} />
                  <span className="command-palette__item-name"><HighlightNew>{item.name}</HighlightNew></span>
                  <span className="command-palette__model"><Sparkles size={11} />{item.model}</span>
                  {item.time && <time>{item.time}</time>}
                  {item.kind === "open" && <CornerUpLeft className="command-palette__open" size={16} />}
                </div>;
              })}
            </div>
            <button className="command-palette__more" type="button">Show More <ChevronDown size={14} /></button>
          </section>

          <section className="command-palette__section command-palette__topics">
            <h2 className="command-palette__section-title">Topics <ChevronDown size={15} /></h2>
            <div className="command-palette__items">
              {topics.map(([name, time]) => <div className="command-palette__item command-palette__topic" key={name}>
                <MessageCircle className="command-palette__topic-icon" size={17} strokeWidth={1.8} />
                <span className="command-palette__item-name"><HighlightNew>{name}</HighlightNew></span>
                <time>{time}</time>
              </div>)}
            </div>
            <button className="command-palette__more" type="button">Show More <ChevronDown size={14} /></button>
          </section>
        </div>

        <footer className="command-palette__footer">
          <span><SlidersHorizontal size={14} /> Select</span>
          <span><CornerUpLeft size={14} /> Open</span>
          <span><kbd>⌘</kbd> + <kbd>/</kbd> Search anytime</span>
        </footer>
      </section>
    </div>
  );
}

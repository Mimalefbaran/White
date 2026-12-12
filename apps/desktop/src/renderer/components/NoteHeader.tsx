import { ChevronDown, FolderClosed, ImagePlus, Plus, Smile, Tag } from "lucide-react";
import { Glyph } from "./Glyph";

interface NoteHeaderProps {
  title: string;
  onTitleChange: (title: string) => void;
  folderNoteLabel: string;
  tagLabel: string;
}

/** Icon/banner actions, title, properties and the "New Property" row. */
export function NoteHeader({ title, onTitleChange, folderNoteLabel, tagLabel }: NoteHeaderProps) {
  return (
    <header className="note-header">
      <div className="note-header__actions">
        <button type="button" className="note-action">
          <Glyph icon={Smile} size={12} stroke={1} />
          <span>Add Icon</span>
        </button>
        <button type="button" className="note-action">
          <Glyph icon={ImagePlus} size={12} stroke={1} />
          <span>Add Banner</span>
        </button>
      </div>

      <input
        className="note-title"
        value={title}
        onChange={(e) => onTitleChange(e.target.value)}
        maxLength={1000}
        spellCheck={false}
        dir="auto"
        aria-label="Title"
      />

      <div className="properties">
        <button type="button" className="properties__toggle" aria-label="Toggle properties">
          <Glyph icon={ChevronDown} size={10} stroke={1.5} />
        </button>
        <div className="chip chip--strong">
          <Glyph icon={FolderClosed} size={10} stroke={1} />
          <span>{folderNoteLabel}</span>
        </div>
        <div className="chip chip--muted">
          <Glyph icon={Tag} size={10} stroke={1} />
          <span>{tagLabel}</span>
        </div>
      </div>

      <button type="button" className="new-property">
        <Glyph icon={Plus} size={10} stroke={1} />
        <span>New Property</span>
      </button>
    </header>
  );
}

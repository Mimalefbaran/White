import { useCallback, useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { Editor } from "@tiptap/core";
import type { NoteSummaryDto } from "../../shared/ipc";
import { NoteEditor } from "./NoteEditor";
import { useNote } from "../useNote";

interface SplitNotePaneProps {
  noteId: string;
  currentNoteId: string;
  notes: NoteSummaryDto[];
  onSelectNote: (noteId: string) => void;
  onCreateNote: () => void;
  onTitleChange: (noteId: string, title: string) => void;
  onClose: () => void;
  onRegisterFlush: (flush: (() => Promise<void>) | null) => void;
}

/** An independent, editable note surface with its own autosave queue. */
export function SplitNotePane({
  noteId,
  currentNoteId,
  notes,
  onSelectNote,
  onCreateNote,
  onTitleChange,
  onClose,
  onRegisterFlush,
}: SplitNotePaneProps) {
  const {
    note,
    title,
    images,
    direction,
    saveError,
    retrySave,
    flushNow,
    setTitle,
    setDoc,
  } = useNote(noteId, false);
  const pageRef = useRef<HTMLDivElement>(null);
  const onEditorReady = useCallback((_editor: Editor | null) => {}, []);

  useEffect(() => {
    onRegisterFlush(flushNow);
    return () => onRegisterFlush(null);
  }, [flushNow, onRegisterFlush]);

  useEffect(() => {
    if (note) onTitleChange(noteId, title);
  }, [note?.id, noteId, title, onTitleChange]);

  const availableNotes = notes.filter((item) => item.id !== currentNoteId);

  return (
    <section
      className="split-note-pane main"
      aria-label="Second note"
      data-split-note-id={noteId}
    >
      <header className="split-note-pane__toolbar">
        <select
          className="split-note-pane__select"
          aria-label="Choose note for split view"
          value={noteId}
          onChange={(event) => onSelectNote(event.currentTarget.value)}
          disabled={availableNotes.length === 0}
        >
          {availableNotes.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title.trim() || "Untitled"}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="split-note-pane__new"
          onClick={onCreateNote}
        >
          + New note
        </button>
        <button
          type="button"
          className="split-note-pane__close"
          aria-label="Close split view"
          title="Close split view"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </header>
      {!note ? (
        <div className="split-note-pane__loading" role="status">Loading note…</div>
      ) : (
        <div className="split-note-pane__scroll">
          <div className="split-note-pane__page" ref={pageRef}>
            <div className="note-content split-note-pane__content">
              <input
                className="note-title split-note-pane__title"
                aria-label="Second note title"
                value={title}
                onChange={(event) => setTitle(event.currentTarget.value)}
                placeholder="Untitled"
              />
              {images.length > 0 && (
                <div className="split-note-pane__images" aria-label="Note images">
                  {images.map((image) => (
                    <figure key={image.id}>
                      <img src={image.src} alt={image.alt} />
                      {image.caption?.trim() ? <figcaption>{image.caption}</figcaption> : null}
                    </figure>
                  ))}
                </div>
              )}
              <NoteEditor
                key={note.id}
                initialDoc={note.doc}
                direction={direction}
                images={[]}
                pageRef={pageRef}
                layoutVersion={title}
                onChange={setDoc}
                onEditorReady={onEditorReady}
              />
              {saveError && (
                <p className="split-note-pane__error" role="alert">
                  {saveError}
                  <button type="button" onClick={retrySave}>Retry save</button>
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

import { useCallback, useState } from "react";
import type { Editor } from "@tiptap/core";
import { Breadcrumb } from "./components/Breadcrumb";
import { EditingToolbar } from "./components/EditingToolbar";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { LeftRail, RightRail } from "./components/Rails";
import { RightSidebarToggle, SidebarToggle, TabStrip } from "./components/TopBar";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";

export function App() {
  const { note, title, setTitle, setDoc } = useNote();
  const [editorBinding, setEditorBinding] = useState<{
    noteId: string | null;
    editor: Editor | null;
  }>({ noteId: null, editor: null });
  const onEditorReady = useCallback((instance: Editor | null) => {
    setEditorBinding({ noteId: note?.id ?? null, editor: instance });
  }, [note?.id]);
  if (!note) return null;

  const editor = editorBinding.noteId === note.id ? editorBinding.editor : null;
  const label = title.trim() === "" ? UNTITLED : title;

  return (
    <div className="app">
      <SidebarToggle />
      <TabStrip noteLabel={label} otherTabs={DESIGN_FIXTURE.otherTabs} />
      <RightSidebarToggle />

      <div className="line line--v-left" />
      <div className="line line--v-right" />
      <div className="line line--h" />

      <LeftRail />
      <main className="main">
        <div className="editor-toolbar-row">
          <Breadcrumb folderName={DESIGN_FIXTURE.folderName} title={label} />
          <EditingToolbar key={note.id} editor={editor} />
        </div>
        <div className="page">
          <article className="note">
            <div className="note-layout">
              <div className="note-content">
                <NoteHeader
                  title={title}
                  onTitleChange={setTitle}
                  folderNoteLabel={DESIGN_FIXTURE.folderNoteLabel}
                  tagLabel={DESIGN_FIXTURE.tagLabel}
                />
                <NoteEditor
                  key={note.id}
                  initialDoc={note.doc}
                  onChange={setDoc}
                  onEditorReady={onEditorReady}
                />
              </div>
              <aside
                id="note-comments-sidebar"
                className="note-comments-slot"
                aria-label="Comments beside note text"
              />
            </div>
          </article>
        </div>
      </main>
      <RightRail />
    </div>
  );
}

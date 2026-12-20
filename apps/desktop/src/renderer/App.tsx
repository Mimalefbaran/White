import { useCallback, useState } from "react";
import type { Editor } from "@tiptap/core";
import { Breadcrumb } from "./components/Breadcrumb";
import { EditingToolbar } from "./components/EditingToolbar";
import { NoteEditor } from "./components/NoteEditor";
import { TableOfContents } from "./components/TableOfContents";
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
  const [commentSidebar, setCommentSidebar] = useState<{
    noteId: string | null;
    visible: boolean;
  }>({ noteId: null, visible: false });
  const onEditorReady = useCallback((instance: Editor | null) => {
    setEditorBinding({ noteId: note?.id ?? null, editor: instance });
  }, [note?.id]);
  const onCommentsVisibilityChange = useCallback((visible: boolean) => {
    setCommentSidebar({ noteId: note?.id ?? null, visible });
  }, [note?.id]);
  if (!note) return null;

  const editor = editorBinding.noteId === note.id ? editorBinding.editor : null;
  const commentsVisible = commentSidebar.noteId === note.id && commentSidebar.visible;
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
          <EditingToolbar
            key={note.id}
            editor={editor}
            onCommentsVisibilityChange={onCommentsVisibilityChange}
          />
        </div>
        <div className="page">
          <article className="note">
            <div className={commentsVisible ? "note-layout has-comments" : "note-layout"}>
              <TableOfContents editor={editor} />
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
                aria-hidden={!commentsVisible}
                hidden={!commentsVisible}
              />
            </div>
          </article>
        </div>
      </main>
      <RightRail />
    </div>
  );
}

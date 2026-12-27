import { useCallback, useEffect, useState } from "react";
import type { Editor } from "@tiptap/core";
import { Breadcrumb } from "./components/Breadcrumb";
import { EditingToolbar } from "./components/EditingToolbar";
import { NoteEditor } from "./components/NoteEditor";
import { TableOfContents } from "./components/TableOfContents";
import { NoteHeader } from "./components/NoteHeader";
import { LeftRail, RightRail } from "./components/Rails";
import { RightSidebarToggle, SidebarToggle, TabStrip } from "./components/TopBar";
import { SecuritySettings } from "./components/SecuritySettings";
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [autoLockMinutes, setAutoLockMinutes] = useState(5);

  const onEditorReady = useCallback((instance: Editor | null) => {
    setEditorBinding({ noteId: note?.id ?? null, editor: instance });
  }, [note?.id]);
  const onCommentsVisibilityChange = useCallback((visible: boolean) => {
    setCommentSidebar({ noteId: note?.id ?? null, visible });
  }, [note?.id]);

  useEffect(() => {
    let cancelled = false;
    window.kos.security.getPreferences().then((preferences) => {
      if (!cancelled) setAutoLockMinutes(preferences.autoLockMinutes);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (autoLockMinutes <= 0) return;
    let timer: number | undefined;
    let lastPointerMove = 0;
    const scheduleLock = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void window.kos.security.lock().catch((error: unknown) => {
          console.error("[security] Automatic lock failed:", error);
        });
      }, autoLockMinutes * 60_000);
    };
    const onPointerMove = () => {
      const now = Date.now();
      if (now - lastPointerMove < 900) return;
      lastPointerMove = now;
      scheduleLock();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") scheduleLock();
    };

    window.addEventListener("pointerdown", scheduleLock);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("keydown", scheduleLock);
    window.addEventListener("wheel", scheduleLock, { passive: true });
    window.addEventListener("touchstart", scheduleLock, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    scheduleLock();

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener("pointerdown", scheduleLock);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("keydown", scheduleLock);
      window.removeEventListener("wheel", scheduleLock);
      window.removeEventListener("touchstart", scheduleLock);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [autoLockMinutes]);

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

      <LeftRail onSettings={() => setSettingsOpen(true)} />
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
      {settingsOpen && (
        <SecuritySettings
          autoLockMinutes={autoLockMinutes}
          onAutoLockChange={setAutoLockMinutes}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}

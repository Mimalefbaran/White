import { useState } from "react";
import { Breadcrumb } from "./components/Breadcrumb";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { TabsListPage } from "./components/TabsListPage";
import { LeftRail, RightRail } from "./components/Rails";
import { RightSidebarToggle, SidebarToggle, TabStrip } from "./components/TopBar";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";

export function App() {
  const { note, title, setTitle, setDoc } = useNote();
  const [tabListOpen, setTabListOpen] = useState(false);

  if (!note) return null;

  const label = title.trim() === "" ? UNTITLED : title;

  return (
    <div className="app">
      <SidebarToggle />
      <TabStrip
        noteLabel={label}
        otherTabs={DESIGN_FIXTURE.otherTabs}
        tabListOpen={tabListOpen}
        onToggleTabList={() => setTabListOpen((open) => !open)}
      />
      <RightSidebarToggle />

      <div className="line line--v-left" />
      <div className="line line--v-right" />
      <div className="line line--h" />

      <LeftRail />
      <main className="main">
        {tabListOpen ? (
          <TabsListPage
            noteTitle={label}
            noteDoc={note.doc}
            onSelectNote={() => setTabListOpen(false)}
          />
        ) : (
          <>
            <Breadcrumb folderName={DESIGN_FIXTURE.folderName} title={label} />
            <div className="page">
              <article className="note">
                <NoteHeader
                  title={title}
                  onTitleChange={setTitle}
                  folderNoteLabel={DESIGN_FIXTURE.folderNoteLabel}
                  tagLabel={DESIGN_FIXTURE.tagLabel}
                />
                <NoteEditor key={note.id} initialDoc={note.doc} onChange={setDoc} />
              </article>
            </div>
          </>
        )}
      </main>
      <RightRail />
    </div>
  );
}

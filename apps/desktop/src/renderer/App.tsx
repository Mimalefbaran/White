import { useState } from "react";
import { Breadcrumb } from "./components/Breadcrumb";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { LeftRail, RightRail } from "./components/Rails";
import { RightSidebarToggle, SidebarToggle, TabStrip } from "./components/TopBar";
import { Settings } from "./components/Settings";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";

export function App() {
  const { note, title, setTitle, setDoc } = useNote();
  const [settingsOpen, setSettingsOpen] = useState(false);
  if (!note) return null;
  const label = title.trim() === "" ? UNTITLED : title;
  const toggleSettings = () => setSettingsOpen((open) => !open);

  return (
    <div className="app">
      <SidebarToggle />
      <TabStrip noteLabel={label} otherTabs={DESIGN_FIXTURE.otherTabs}
        settingsOpen={settingsOpen}
        onNoteTabClick={() => setSettingsOpen(false)}
        onSettingsTabClick={() => setSettingsOpen(true)}
        onCloseSettings={() => setSettingsOpen(false)} />
      <RightSidebarToggle />
      <div className="line line--v-left" />
      <div className="line line--v-right" />
      <div className="line line--h" />
      <LeftRail onSettingsClick={toggleSettings} settingsActive={settingsOpen} />
      <main className="main">
        {settingsOpen ? <Settings onClose={() => setSettingsOpen(false)} /> : <>
          <Breadcrumb folderName={DESIGN_FIXTURE.folderName} title={label} />
          <div className="page">
            <article className="note">
              <NoteHeader title={title} onTitleChange={setTitle}
                folderNoteLabel={DESIGN_FIXTURE.folderNoteLabel} tagLabel={DESIGN_FIXTURE.tagLabel} />
              <NoteEditor key={note.id} initialDoc={note.doc} onChange={setDoc} />
            </article>
          </div>
        </>}
      </main>
      <RightRail />
    </div>
  );
}

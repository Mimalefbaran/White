import { useState } from "react";
import { Breadcrumb } from "./components/Breadcrumb";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { LeftRail, RightRail } from "./components/Rails";
import { RightSidebarToggle, SidebarToggle, TabStrip } from "./components/TopBar";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { PdfReader } from "./PdfReader";
import { useNote } from "./useNote";

export function App() {
  const [pdfOpen, setPdfOpen] = useState(false);
  const { note, title, setTitle, setDoc } = useNote();

  if (pdfOpen) {
    return <PdfReader onClose={() => setPdfOpen(false)} />;
  }
  if (!note) return null;

  const label = title.trim() === "" ? UNTITLED : title;

  return (
    <div className="app">
      <SidebarToggle />
      <TabStrip
        noteLabel={label}
        otherTabs={DESIGN_FIXTURE.otherTabs}
        onNewTab={() => setPdfOpen(true)}
      />
      <RightSidebarToggle />

      <div className="line line--v-left" />
      <div className="line line--v-right" />
      <div className="line line--h" />

      <LeftRail />
      <main className="main">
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
      </main>
      <RightRail />
    </div>
  );
}

import { useState, type DragEvent as ReactDragEvent } from "react";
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
  const [pendingPdfFile, setPendingPdfFile] = useState<File | null>(null);
  const [isPdfDragActive, setIsPdfDragActive] = useState(false);
  const { note, title, setTitle, setDoc } = useNote();

  const handleMainDragOver = (event: ReactDragEvent<HTMLElement>) => {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsPdfDragActive(true);
  };

  const handleMainDragLeave = (event: ReactDragEvent<HTMLElement>) => {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return;
    setIsPdfDragActive(false);
  };

  const handleMainDrop = (event: ReactDragEvent<HTMLElement>) => {
    setIsPdfDragActive(false);
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    event.stopPropagation();

    const pdfFile = Array.from(event.dataTransfer.files).find(
      (file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"),
    );
    if (!pdfFile) return;

    setPendingPdfFile(pdfFile);
    setPdfOpen(true);
  };

  if (pdfOpen) {
    return (
      <PdfReader
        initialFile={pendingPdfFile}
        onClose={() => {
          setPdfOpen(false);
          setPendingPdfFile(null);
        }}
      />
    );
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
      <main
        className={isPdfDragActive ? "main is-pdf-drop-target" : "main"}
        onDragOverCapture={handleMainDragOver}
        onDragLeaveCapture={handleMainDragLeave}
        onDropCapture={handleMainDrop}
      >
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

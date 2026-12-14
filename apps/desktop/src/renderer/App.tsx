import { useState } from "react";
import { Breadcrumb } from "./components/Breadcrumb";
import { CalendarView } from "./components/CalendarView";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { LeftRail, RightRail } from "./components/Rails";
import { RightSidebarToggle, SidebarToggle, TabStrip } from "./components/TopBar";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";

export function App() {
  const { note, title, setTitle, setDoc } = useNote();
  const [activeTab, setActiveTab] = useState<"note" | "calendar">("note");
  const [calendarCreateRequest, setCalendarCreateRequest] = useState(0);
  if (!note) return null;

  const label = title.trim() === "" ? UNTITLED : title;

  return (
    <div className="app">
      <SidebarToggle />
      <TabStrip
        noteLabel={label}
        otherTabs={DESIGN_FIXTURE.otherTabs}
        activeTab={activeTab}
        onSelect={(tab) => {
          if (tab === "note" || tab === "calendar") setActiveTab(tab);
        }}
      />
      <RightSidebarToggle />

      <div className="line line--v-left" />
      <div className="line line--v-right" />
      <div className="line line--h" />

      <LeftRail onCalendarClick={() => setActiveTab("calendar")} />
      <main className={activeTab === "calendar" ? "main main--calendar" : "main"}>
        {activeTab === "calendar" ? (
          <CalendarView createRequest={calendarCreateRequest} />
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
      <RightRail calendarMode={activeTab === "calendar"} onCreateEvent={() => setCalendarCreateRequest((value) => value + 1)} />
    </div>
  );
}

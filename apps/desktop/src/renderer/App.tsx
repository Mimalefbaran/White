import { useState } from "react";
import { Breadcrumb } from "./components/Breadcrumb";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { LeftRail, RightRail } from "./components/Rails";
import { RightSidebarToggle, SidebarToggle, TabStrip } from "./components/TopBar";
import { CalendarView } from "./CalendarView";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";

type ActiveView = "note" | "calendar";

export function App() {
  const [activeView, setActiveView] = useState<ActiveView>("note");
  const { note, title, setTitle, setDoc } = useNote();
  if (!note) return null;

  const label = title.trim() === "" ? UNTITLED : title;
  const toggleCalendar = () => {
    setActiveView((current) => current === "calendar" ? "note" : "calendar");
  };

  return (
    <div className="app">
      <SidebarToggle />
      <TabStrip noteLabel={label} otherTabs={DESIGN_FIXTURE.otherTabs} />
      <RightSidebarToggle />
      <div className="line line--v-left" />
      <div className="line line--v-right" />
      <div className="line line--h" />
      <LeftRail calendarActive={activeView === "calendar"} onCalendarClick={toggleCalendar} />
      <main className="main">
        {activeView === "calendar" ? (
          <CalendarView />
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

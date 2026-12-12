import { useState } from "react";
import { Breadcrumb } from "./components/Breadcrumb";
import { NewTabPage } from "./components/NewTabPage";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { LeftRail, RightRail } from "./components/Rails";
import { RightSidebarToggle, SidebarToggle, TabStrip } from "./components/TopBar";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";

type WorkspaceTab = "note" | "new-tab";

interface TabState {
  openTabs: WorkspaceTab[];
  activeTab: WorkspaceTab;
}

export function App() {
  const { note, title, setTitle, setDoc } = useNote();
  const [tabState, setTabState] = useState<TabState>({
    openTabs: ["note"],
    activeTab: "note",
  });

  if (!note) return null;

  const label = title.trim() === "" ? UNTITLED : title;
  const isNewTabActive = tabState.activeTab === "new-tab";
  const showNoteTab = tabState.openTabs.includes("note");
  const showNewTab = tabState.openTabs.includes("new-tab");
  const otherTabs =
    tabState.openTabs.length === 1 && showNoteTab ? DESIGN_FIXTURE.otherTabs : [];

  const selectTab = (tab: WorkspaceTab) => {
    setTabState((current) =>
      current.openTabs.includes(tab) ? { ...current, activeTab: tab } : current,
    );
  };

  const openNewTab = () => {
    setTabState((current) => ({
      openTabs: current.openTabs.includes("new-tab")
        ? current.openTabs
        : [...current.openTabs, "new-tab"],
      activeTab: "new-tab",
    }));
  };

  const closeTab = (tab: WorkspaceTab) => {
    setTabState((current) => {
      if (!current.openTabs.includes(tab)) return current;

      const openTabs = current.openTabs.filter((openTab) => openTab !== tab);
      if (openTabs.length === 0) {
        return { openTabs: ["new-tab"], activeTab: "new-tab" };
      }

      return {
        openTabs,
        activeTab:
          current.activeTab === tab ? openTabs[openTabs.length - 1] : current.activeTab,
      };
    });
  };

  const openRecentFile = () => {
    setTabState({ openTabs: ["note"], activeTab: "note" });
  };

  return (
    <div className="app">
      <SidebarToggle />
      <TabStrip
        noteLabel={label}
        otherTabs={otherTabs}
        showNoteTab={showNoteTab}
        showNewTab={showNewTab}
        activeTab={tabState.activeTab}
        onSelectNote={() => selectTab("note")}
        onSelectNewTab={() => selectTab("new-tab")}
        onCloseNote={() => closeTab("note")}
        onCloseNewTab={() => closeTab("new-tab")}
        onNewTab={openNewTab}
      />
      <RightSidebarToggle />

      <div className="line line--v-left" />
      <div className="line line--v-right" />
      <div className="line line--h" />

      <LeftRail />
      {isNewTabActive ? (
        <main className="main">
          <NewTabPage recentFileTitle={label} onOpenRecentFile={openRecentFile} />
        </main>
      ) : (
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
      )}
      <RightRail />
    </div>
  );
}

import { useState } from "react";
import { Breadcrumb } from "./components/Breadcrumb";
import { NewTabPage } from "./components/NewTabPage";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { LeftRail, RightRail } from "./components/Rails";
import { RightSidebarToggle, SidebarToggle, TabStrip } from "./components/TopBar";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";

interface TabState {
  openTabs: string[];
  activeTab: string;
  nextNewTabId: number;
}

export function App() {
  const { note, title, setTitle, setDoc } = useNote();
  const [tabState, setTabState] = useState<TabState>({
    openTabs: ["note"],
    activeTab: "note",
    nextNewTabId: 1,
  });

  if (!note) return null;

  const label = title.trim() === "" ? UNTITLED : title;
  const isNewTabActive = tabState.activeTab !== "note";
  const showNoteTab = tabState.openTabs.includes("note");
  const newTabs = tabState.openTabs
    .filter((id) => id !== "note")
    .map((id, index) => ({
      id,
      label: index === 0 ? "New tab" : "New tab " + (index + 1),
    }));
  const otherTabs =
    tabState.openTabs.length === 1 && showNoteTab ? DESIGN_FIXTURE.otherTabs : [];

  const selectTab = (tabId: string) => {
    setTabState((current) =>
      current.openTabs.includes(tabId) ? { ...current, activeTab: tabId } : current,
    );
  };

  const openNewTab = () => {
    setTabState((current) => {
      const id = "new-tab-" + current.nextNewTabId;
      return {
        openTabs: [...current.openTabs, id],
        activeTab: id,
        nextNewTabId: current.nextNewTabId + 1,
      };
    });
  };

  const closeTab = (tabId: string) => {
    setTabState((current) => {
      if (!current.openTabs.includes(tabId)) return current;
      const openTabs = current.openTabs.filter((openTab) => openTab !== tabId);

      if (openTabs.length === 0) {
        const fallbackId = "new-tab-" + current.nextNewTabId;
        return {
          openTabs: [fallbackId],
          activeTab: fallbackId,
          nextNewTabId: current.nextNewTabId + 1,
        };
      }

      return {
        ...current,
        openTabs,
        activeTab:
          current.activeTab === tabId ? openTabs[openTabs.length - 1] : current.activeTab,
      };
    });
  };

  const openRecentFile = () => {
    setTabState((current) => ({
      ...current,
      openTabs: ["note"],
      activeTab: "note",
    }));
  };

  return (
    <div className="app">
      <SidebarToggle />
      <TabStrip
        noteLabel={label}
        otherTabs={otherTabs}
        showNoteTab={showNoteTab}
        newTabs={newTabs}
        activeTab={tabState.activeTab}
        onSelectTab={selectTab}
        onCloseTab={closeTab}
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

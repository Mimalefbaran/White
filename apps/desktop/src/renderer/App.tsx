import { useEffect, useState } from "react";
import { Breadcrumb } from "./components/Breadcrumb";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { LeftRail, RightRail } from "./components/Rails";
import { RightSidebarToggle, SearchField, SidebarToggle, TabStrip } from "./components/TopBar";
import { SearchPanel, type SearchFilter } from "./components/SearchPanel";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";

export function App() {
  const { note, title, setTitle, setDoc } = useNote();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFilter, setSearchFilter] = useState<SearchFilter>("all");
  const [selectedSearchResult, setSelectedSearchResult] = useState("product-roadmap");

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((open) => !open);
      } else if (event.key === "Escape") {
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!note) return null;

  const label = title.trim() === "" ? UNTITLED : title;

  return (
    <div className={searchOpen ? "app app--search-open" : "app"}>
      <SidebarToggle />
      {searchOpen && <SearchField query={searchQuery} onQueryChange={setSearchQuery} />}
      <TabStrip
        noteLabel={label}
        otherTabs={DESIGN_FIXTURE.otherTabs}
        searchOpen={searchOpen}
        onOpenSearch={() => setSearchOpen(true)}
      />
      <RightSidebarToggle />

      <div className="line line--v-left" />
      {searchOpen && <div className="line line--v-search" />}
      <div className="line line--v-right" />
      <div className="line line--h" />

      <LeftRail />
      {searchOpen && (
        <SearchPanel
          query={searchQuery}
          activeFilter={searchFilter}
          selectedResultId={selectedSearchResult}
          onFilterChange={setSearchFilter}
          onSelectResult={setSelectedSearchResult}
        />
      )}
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

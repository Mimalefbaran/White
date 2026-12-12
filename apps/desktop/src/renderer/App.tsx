import { useEffect, useState } from "react";
import type { SearchNoteDto } from "../shared/ipc";
import { Breadcrumb } from "./components/Breadcrumb";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { LeftRail, RightRail } from "./components/Rails";
import { SearchPanel, type SearchFilter } from "./components/SearchPanel";
import { RightSidebarToggle, SearchField, SidebarToggle, TabStrip } from "./components/TopBar";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";

export function App() {
  const { note, title, setTitle, setDoc, openNote } = useNote();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFilter, setSearchFilter] = useState<SearchFilter>("all");
  const [searchResults, setSearchResults] = useState<SearchNoteDto[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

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

  useEffect(() => {
    if (!searchOpen) return;
    let cancelled = false;
    setSearchLoading(true);
    setSearchError(null);
    const timer = window.setTimeout(() => {
      window.kos.searchNotes(searchQuery)
        .then((results) => {
          if (cancelled) return;
          setSearchResults(results);
          setSearchLoading(false);
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          setSearchError(error instanceof Error ? error.message : "Search is unavailable");
          setSearchLoading(false);
        });
    }, 140);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchOpen, searchQuery]);

  if (!note) return null;

  const label = title.trim() === "" ? UNTITLED : title;
  const openSearchResult = (id: string) => {
    void openNote(id)
      .then(() => setSearchOpen(false))
      .catch((error: unknown) => {
        setSearchError(error instanceof Error ? error.message : "The note could not be opened");
      });
  };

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
          results={searchResults}
          activeFilter={searchFilter}
          selectedResultId={note.id}
          loading={searchLoading}
          error={searchError}
          onFilterChange={setSearchFilter}
          onOpenResult={openSearchResult}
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

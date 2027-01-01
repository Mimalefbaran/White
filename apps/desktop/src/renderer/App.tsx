import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import type { Editor } from "@tiptap/core";
import type { SearchNoteDto } from "../shared/ipc";
import { Breadcrumb } from "./components/Breadcrumb";
import { CommandPalette, type SoftwareCommandId } from "./components/CommandPalette";
import { EditingToolbar } from "./components/EditingToolbar";
import { FullScreenSearch } from "./components/FullScreenSearch";
import { NoteEditor } from "./components/NoteEditor";
import { TableOfContents } from "./components/TableOfContents";
import { NoteHeader } from "./components/NoteHeader";
import { LeftRail, RightRail } from "./components/Rails";
import { SearchPanel, type SearchFilter } from "./components/SearchPanel";
import { SearchBrowser } from "./components/SearchBrowser";
import { RightSidebarToggle, SearchField, SidebarToggle, TabStrip } from "./components/TopBar";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";
import { addRecentSearch, parseRecentSearches, RECENT_SEARCHES_STORAGE_KEY, removeRecentSearch } from "./search-history.js";

const MIN_SEARCH_PANEL_WIDTH = 240;
const SEARCH_PANEL_CLOSE_DRAG_DISTANCE = 72;

interface SearchPanelResizeState {
  pointerId: number;
  startX: number;
  startWidth: number;
}

function measureMaxSearchPanelWidth(): number {
  const leftDivider = document.querySelector<HTMLElement>(".line--v-left");
  const rightDivider = document.querySelector<HTMLElement>(".line--v-right");
  if (!leftDivider || !rightDivider) {
    // The rails and three one-pixel grid dividers bound the usable search track.
    return Math.max(MIN_SEARCH_PANEL_WIDTH, window.innerWidth - 46 - 46 - 3);
  }

  const leftCenter = (leftDivider.getBoundingClientRect().left + leftDivider.getBoundingClientRect().right) / 2;
  const rightCenter = (rightDivider.getBoundingClientRect().left + rightDivider.getBoundingClientRect().right) / 2;
  // The distance between divider centers includes half of each border and
  // the one-pixel search divider; keep those tracks outside the search panel.
  return Math.max(MIN_SEARCH_PANEL_WIDTH, Math.abs(rightCenter - leftCenter) - 2);
}

interface SearchHighlightRequest {
  noteId: string;
  query: string;
  requestId: number;
}

export function App() {
  const { note, title, setTitle, setDoc, openNote } = useNote();
  const pageRef = useRef<HTMLDivElement>(null);
  const [editorBinding, setEditorBinding] = useState<{
    noteId: string | null;
    editor: Editor | null;
  }>({ noteId: null, editor: null });
  const [commentSidebar, setCommentSidebar] = useState<{
    noteId: string | null;
    visible: boolean;
  }>({ noteId: null, visible: false });
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchBrowserOpen, setSearchBrowserOpen] = useState(false);
  const [fullScreenSearchOpen, setFullScreenSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      return parseRecentSearches(window.localStorage.getItem(RECENT_SEARCHES_STORAGE_KEY));
    } catch {
      return [];
    }
  });
  const [searchFilter, setSearchFilter] = useState<SearchFilter>("all");
  const [searchResults, setSearchResults] = useState<SearchNoteDto[]>([]);
  const [searchContentRevision, setSearchContentRevision] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandPaletteInitialQuery, setCommandPaletteInitialQuery] = useState("/");
  const [searchPanelWidth, setSearchPanelWidth] = useState<number | null>(null);
  const [browserPanelWidth, setBrowserPanelWidth] = useState<number | null>(null);
  const [searchPanelResizing, setSearchPanelResizing] = useState(false);
  const [searchHighlightRequest, setSearchHighlightRequest] = useState<SearchHighlightRequest | null>(null);
  const [searchMatchInfo, setSearchMatchInfo] = useState<{
    noteId: string | null;
    query: string;
    count: number;
  }>({ noteId: null, query: "", count: 0 });
  const [searchMatchIndex, setSearchMatchIndex] = useState(0);
  const searchHighlightRequestRef = useRef(0);
  const searchContentChangedRef = useRef(false);
  const searchPanelResizeRef = useRef<SearchPanelResizeState | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(recentSearches));
    } catch {
      // Search history is a convenience; searching should still work when storage is unavailable.
    }
  }, [recentSearches]);

  const defaultSearchPanelWidth = Math.min(420, Math.max(240, window.innerWidth * 0.28));
  const [maxSearchPanelWidth, setMaxSearchPanelWidth] = useState(measureMaxSearchPanelWidth);
  const currentSearchPanelWidth = searchPanelWidth ?? defaultSearchPanelWidth;
  // Browser mode pins the width chosen when it was opened. A larger window
  // therefore gives space to the editor instead of stretching the browser pane.
  // If the window becomes narrower, clamp only the displayed width and retain
  // the preferred width so it is restored when space is available again.
  const renderedSearchPanelWidth = searchBrowserOpen && browserPanelWidth !== null
    ? Math.min(browserPanelWidth, maxSearchPanelWidth)
    : currentSearchPanelWidth;
  const browserAvailable = searchOpen && !fullScreenSearchOpen &&
    currentSearchPanelWidth >= maxSearchPanelWidth - 2;

  const openSearchBrowser = () => {
    if (!browserAvailable) return;
    setBrowserPanelWidth(currentSearchPanelWidth);
    setSearchBrowserOpen(true);
  };

  const closeSearchBrowser = () => {
    if (browserPanelWidth !== null) {
      setSearchPanelWidth(Math.min(browserPanelWidth, maxSearchPanelWidth));
    }
    setBrowserPanelWidth(null);
    setSearchBrowserOpen(false);
  };

  const onEditorReady = useCallback((instance: Editor | null) => {
    setEditorBinding({ noteId: note?.id ?? null, editor: instance });
  }, [note?.id]);
  const onCommentsVisibilityChange = useCallback((visible: boolean) => {
    setCommentSidebar({ noteId: note?.id ?? null, visible });
  }, [note?.id]);
  const onSearchMatchCountChange = useCallback((query: string, count: number) => {
    const noteId = note?.id ?? null;
    setSearchMatchInfo((current) =>
      current.noteId === noteId && current.query === query && current.count === count
        ? current
        : { noteId, query, count },
    );
    setSearchMatchIndex((current) => count > 0 ? Math.min(current, count - 1) : 0);
  }, [note?.id]);

  const onSearchPanelPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const panel = event.currentTarget.closest(".app")?.querySelector<HTMLElement>(".search-panel");
    if (!panel) return;

    event.preventDefault();
    searchPanelResizeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: panel.getBoundingClientRect().width,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setSearchPanelResizing(true);
  };

  const onSearchPanelPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = searchPanelResizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const requestedWidth = drag.startWidth + event.clientX - drag.startX;
    // Keep the panel visibly pinned at its minimum width. Only a deliberate
    // extra pull past that point dismisses search instead of shrinking it.
    if (requestedWidth <= MIN_SEARCH_PANEL_WIDTH - SEARCH_PANEL_CLOSE_DRAG_DISTANCE) {
      finishSearchPanelResize();
      closeSearch();
      return;
    }

    const nextWidth = Math.min(
      maxSearchPanelWidth,
      Math.max(MIN_SEARCH_PANEL_WIDTH, requestedWidth),
    );
    setSearchPanelWidth(nextWidth);
  };

  const finishSearchPanelResize = () => {
    searchPanelResizeRef.current = null;
    setSearchPanelResizing(false);
  };

  const onSearchPanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();

    const width = searchPanelWidth ?? defaultSearchPanelWidth;
    if (event.key === "ArrowLeft" && width <= MIN_SEARCH_PANEL_WIDTH) {
      closeSearch();
      return;
    }

    const nextWidth = event.key === "Home"
      ? MIN_SEARCH_PANEL_WIDTH
      : event.key === "End"
        ? maxSearchPanelWidth
        : width + (event.key === "ArrowRight" ? 16 : -16);
    setSearchPanelWidth(Math.min(maxSearchPanelWidth, Math.max(MIN_SEARCH_PANEL_WIDTH, nextWidth)));
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const modifierPressed = event.metaKey || event.ctrlKey;
      if (modifierPressed && event.shiftKey && event.key.toLowerCase() === "p") {
        event.preventDefault();
        setCommandPaletteInitialQuery("");
        setCommandOpen(true);
        setFullScreenSearchOpen(false);
        setSearchOpen(false);
        setSearchHighlightRequest(null);
      } else if (modifierPressed && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
        setFullScreenSearchOpen(false);
      } else if (event.key === "Escape") {
        if (event.target instanceof Element && event.target.closest(".note-title")) return;
        if (commandOpen) {
          setCommandOpen(false);
          return;
        }
        setFullScreenSearchOpen(false);
        setSearchOpen(false);
        setSearchHighlightRequest(null);
      }
    };
    const onOpenCommandPalette = () => {
      setCommandPaletteInitialQuery("/");
      setCommandOpen(true);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("kos:open-command-palette", onOpenCommandPalette);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("kos:open-command-palette", onOpenCommandPalette);
    };
  }, [commandOpen]);

  useEffect(() => {
    const updatePanelBounds = () => {
      const maxWidth = measureMaxSearchPanelWidth();
      setMaxSearchPanelWidth(maxWidth);
      setSearchPanelWidth((width) => width === null ? null : Math.min(width, maxWidth));
    };
    updatePanelBounds();
    window.addEventListener("resize", updatePanelBounds);
    return () => window.removeEventListener("resize", updatePanelBounds);
  }, []);

  useEffect(() => {
    // Leaving local search intentionally closes the browser. Resizing the
    // window does not: the browser pane is width-pinned while it is active.
    if (!searchOpen || fullScreenSearchOpen) {
      setSearchBrowserOpen(false);
      setBrowserPanelWidth(null);
    }
  }, [searchOpen, fullScreenSearchOpen]);

  useEffect(() => {
    setSearchMatchIndex(0);
    setSearchMatchInfo({ noteId: null, query: searchQuery, count: 0 });
    if (!searchQuery.trim()) {
      setSearchHighlightRequest(null);
      return;
    }

    setSearchHighlightRequest((current) => {
      if (!current || current.query === searchQuery) return current;
      return {
        ...current,
        query: searchQuery,
        requestId: ++searchHighlightRequestRef.current,
      };
    });
  }, [searchQuery]);

  useEffect(() => {
    const normalizedQuery = searchQuery.trim().replace(/\s+/gu, " ");
    if (!searchOpen || !normalizedQuery) return;

    const historyTimer = window.setTimeout(() => {
      setRecentSearches((current) => addRecentSearch(current, normalizedQuery));
    }, 650);
    return () => window.clearTimeout(historyTimer);
  }, [searchOpen, searchQuery]);

  useEffect(() => {
    if (!searchOpen) return;
    if (!searchQuery.trim()) {
      setSearchResults([]);
      setSearchLoading(false);
      setSearchError(null);
      return;
    }

    let cancelled = false;
    setSearchLoading(true);
    setSearchError(null);
    const searchDelay = searchContentChangedRef.current ? 950 : 140;
    const timer = window.setTimeout(() => {
      searchContentChangedRef.current = false;
      window.kos.searchNotes(searchQuery)
        .then((results) => {
          if (cancelled) return;
          setSearchResults(results);
          setSearchLoading(false);
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          const message = error instanceof Error
            ? error.message.replace(/^Error invoking remote method '[^']+':\s*/, "").replace(/^Error:\s*/, "")
            : "Search is unavailable";
          setSearchError(message);
          setSearchLoading(false);
        });
    }, searchDelay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchOpen, searchQuery, searchContentRevision]);

  if (!note) return null;

  const editor = editorBinding.noteId === note.id ? editorBinding.editor : null;
  const commentsVisible = commentSidebar.noteId === note.id && commentSidebar.visible;
  const label = title.trim() === "" ? UNTITLED : title;

  const activeSearchMatchCount =
    searchMatchInfo.noteId === note.id && searchMatchInfo.query === searchQuery
      ? searchMatchInfo.count
      : 0;
  const navigateSearchMatch = (direction: -1 | 1) => {
    if (activeSearchMatchCount <= 1) return;
    setSearchMatchIndex((current) =>
      (current + direction + activeSearchMatchCount) % activeSearchMatchCount,
    );
  };

  const openSearchResult = (id: string) => {
    const query = searchQuery;
    setSearchMatchIndex(0);
    setSearchMatchInfo({ noteId: id, query, count: 0 });
    void openNote(id)
      .then(() => {
        setFullScreenSearchOpen(false);
        if (query.trim()) {
          setSearchHighlightRequest({
            noteId: id,
            query,
            requestId: ++searchHighlightRequestRef.current,
          });
        }
      })
      .catch((error: unknown) => {
        setSearchError(error instanceof Error ? error.message : "The note could not be opened");
      });
  };

  const onDocumentChanged = (doc: Parameters<typeof setDoc>[0]) => {
    searchContentChangedRef.current = true;
    setDoc(doc);
    setSearchContentRevision((revision) => revision + 1);
  };

  const onTitleChanged = (nextTitle: string) => {
    searchContentChangedRef.current = true;
    setTitle(nextTitle);
    setSearchContentRevision((revision) => revision + 1);
  };

  const closeSearch = () => {
    closeSearchBrowser();
    setFullScreenSearchOpen(false);
    setSearchOpen(false);
    setSearchHighlightRequest(null);
    setSearchMatchInfo({ noteId: null, query: "", count: 0 });
  };

  const runCommand = (command: SoftwareCommandId) => {
    setCommandOpen(false);
    if (command === "search") {
      closeSearchBrowser();
      setSearchQuery("");
      setSearchOpen(true);
      setFullScreenSearchOpen(false);
      return;
    }
    window.dispatchEvent(new CustomEvent("kos:editor-command", { detail: command }));
  };

  const openFullScreenSearch = (query: string) => {
    closeSearchBrowser();
    setSearchQuery(query);
    setSearchOpen(true);
    setCommandOpen(false);
    setFullScreenSearchOpen(true);
  };

  return (
    <div
      className={[
        "app",
        searchOpen ? "app--search-open" : "",
        searchPanelResizing ? "app--search-resizing" : "",
      ].filter(Boolean).join(" ")}
      style={searchPanelWidth === null && !searchBrowserOpen
        ? undefined
        : ({ "--search-panel-w": renderedSearchPanelWidth + "px" } as CSSProperties)}
    >
      <SidebarToggle />
      {searchOpen && !fullScreenSearchOpen && (
        <SearchField
          query={searchQuery}
          browserAvailable={browserAvailable}
          onQueryChange={setSearchQuery}
          onOpenBrowser={openSearchBrowser}
          onClose={closeSearch}
        />
      )}
      <TabStrip
        noteLabel={label}
        otherTabs={DESIGN_FIXTURE.otherTabs}
        searchOpen={searchOpen}
        onOpenSearch={() => {
          closeSearchBrowser();
          setSearchOpen(true);
          setFullScreenSearchOpen(false);
        }}
      />
      <RightSidebarToggle />

      <div className="line line--v-left" />
      {searchOpen && !fullScreenSearchOpen && !searchBrowserOpen && (
        <div
          className={[
            "line--v-search",
            searchPanelResizing ? "line--v-search--resizing" : "",
          ].filter(Boolean).join(" ")}
          role="separator"
          aria-label="Resize search panel"
          aria-orientation="vertical"
          aria-valuemin={MIN_SEARCH_PANEL_WIDTH}
          aria-valuemax={maxSearchPanelWidth}
          aria-valuenow={Math.round(renderedSearchPanelWidth)}
          tabIndex={0}
          onPointerDown={onSearchPanelPointerDown}
          onPointerMove={onSearchPanelPointerMove}
          onPointerUp={finishSearchPanelResize}
          onPointerCancel={finishSearchPanelResize}
          onLostPointerCapture={finishSearchPanelResize}
          onKeyDown={onSearchPanelKeyDown}
        />
      )}
      <div className="line line--v-right" />
      <div className="line line--h" />

      <LeftRail />
      {searchOpen && !fullScreenSearchOpen && (
        searchBrowserOpen
          ? <SearchBrowser onClose={closeSearchBrowser} />
          : <SearchPanel
              query={searchQuery}
              results={searchResults}
              activeFilter={searchFilter}
              selectedResultId={note.id}
              loading={searchLoading}
              error={searchError}
              onFilterChange={setSearchFilter}
              recentSearches={recentSearches}
              onSelectRecentSearch={setSearchQuery}
              onClearRecentSearches={() => setRecentSearches([])}
              onRemoveRecentSearch={(query) => setRecentSearches((current) => removeRecentSearch(current, query))}
              onOpenResult={openSearchResult}
              matchCount={activeSearchMatchCount}
              activeMatchIndex={searchMatchIndex}
              onNavigateMatch={navigateSearchMatch}
            />
      )}
      <main className="main">
        <div className="editor-toolbar-row">
          <Breadcrumb folderName={DESIGN_FIXTURE.folderName} title={label} />
          <EditingToolbar
            key={note.id}
            editor={editor}
            onCommentsVisibilityChange={onCommentsVisibilityChange}
          />
        </div>
        <div className="page" ref={pageRef}>
          <article className="note">
            <div className={commentsVisible ? "note-layout has-comments" : "note-layout"}>
              <TableOfContents editor={editor} />
              <div className="note-content">
                <NoteHeader
                  title={title}
                  images={[]}
                  pageRef={pageRef}
                  onTitleChange={onTitleChanged}
                  folderNoteLabel={DESIGN_FIXTURE.folderNoteLabel}
                  tagLabel={DESIGN_FIXTURE.tagLabel}
                />
                <NoteEditor
                  key={note.id}
                  initialDoc={note.doc}
                  onChange={onDocumentChanged}
                  onEditorReady={onEditorReady}
                  searchHighlight={searchHighlightRequest?.noteId === note.id &&
                    searchHighlightRequest.query === searchQuery && searchQuery.trim()
                    ? { ...searchHighlightRequest, activeIndex: searchMatchIndex }
                    : null}
                  onSearchMatchCountChange={onSearchMatchCountChange}
                />
              </div>
              <aside
                id="note-comments-sidebar"
                className="note-comments-slot"
                aria-label="Comments beside note text"
                aria-hidden={!commentsVisible}
                hidden={!commentsVisible}
              />
            </div>
          </article>
        </div>
      </main>
      <RightRail />

      {commandOpen && (
        <CommandPalette
          key={commandPaletteInitialQuery}
          initialQuery={commandPaletteInitialQuery}
          recentSearches={recentSearches}
          activeFilter={searchFilter}
          onClose={() => setCommandOpen(false)}
          onRun={runCommand}
          onSearch={openFullScreenSearch}
          onFocusNote={() => {
            setCommandOpen(false);
            editor?.chain().focus().run();
          }}
          onFilterChange={setSearchFilter}
        />
      )}
      {fullScreenSearchOpen && (
        <FullScreenSearch
          query={searchQuery}
          results={searchResults}
          activeFilter={searchFilter}
          selectedResultId={note.id}
          loading={searchLoading}
          error={searchError}
          onQueryChange={setSearchQuery}
          onFilterChange={setSearchFilter}
          recentSearches={recentSearches}
          onSelectRecentSearch={setSearchQuery}
          onClearRecentSearches={() => setRecentSearches([])}
          onRemoveRecentSearch={(query) => setRecentSearches((current) => removeRecentSearch(current, query))}
          onOpenResult={openSearchResult}
          matchCount={activeSearchMatchCount}
          activeMatchIndex={searchMatchIndex}
          onNavigateMatch={navigateSearchMatch}
          onClose={() => {
            closeSearch();
          }}
        />
      )}
    </div>
  );
}

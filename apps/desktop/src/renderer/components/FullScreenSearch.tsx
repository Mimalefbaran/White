import { ArrowLeft, Scan } from "lucide-react";
import type { SearchNoteResult } from "./SearchPanel";
import type { SearchFilter } from "./SearchPanel";
import { SearchPanel } from "./SearchPanel";
import { Glyph } from "./Glyph";

interface FullScreenSearchProps {
  query: string;
  results: readonly SearchNoteResult[];
  activeFilter: SearchFilter;
  selectedResultId: string;
  loading: boolean;
  error: string | null;
  onQueryChange: (query: string) => void;
  onFilterChange: (filter: SearchFilter) => void;
  onOpenResult: (id: string) => void;
  recentSearches: readonly string[];
  onSelectRecentSearch: (query: string) => void;
  onClearRecentSearches: () => void;
  onRemoveRecentSearch: (query: string) => void;
  matchCount: number;
  activeMatchIndex: number;
  onNavigateMatch: (direction: -1 | 1) => void;
  onClose: () => void;
}

/** Full-window search mode, opened from the Scan action in the command palette. */
export function FullScreenSearch({
  query,
  results,
  activeFilter,
  selectedResultId,
  loading,
  error,
  onQueryChange,
  onFilterChange,
  onOpenResult,
  recentSearches,
  onSelectRecentSearch,
  onClearRecentSearches,
  onRemoveRecentSearch,
  matchCount,
  activeMatchIndex,
  onNavigateMatch,
  onClose,
}: FullScreenSearchProps) {
  return (
    <section className="search-fullscreen" role="dialog" aria-modal="true" aria-label="Search notes" data-testid="search-dialog">
      <header className="search-fullscreen__header">
        <button
          type="button"
          className="search-fullscreen__back"
          aria-label="Return to note"
          onClick={onClose}
        >
          <Glyph icon={ArrowLeft} size={19} />
        </button>
        <label className="search-fullscreen__field">
          <Glyph icon={Scan} size={19} />
          <input
            type="search"
            role="searchbox"
            className="search-fullscreen__input"
            dir="auto"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search all notes…"
            aria-label="Search notes"
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            autoFocus
          />
        </label>
        <span className="search-fullscreen__hint"><kbd>Esc</kbd> to return</span>
      </header>
      <main className="search-fullscreen__body">
        <SearchPanel
          query={query}
          results={results}
          activeFilter={activeFilter}
          selectedResultId={selectedResultId}
          loading={loading}
          error={error}
          onFilterChange={onFilterChange}
          onOpenResult={onOpenResult}
          recentSearches={recentSearches}
          onSelectRecentSearch={onSelectRecentSearch}
          onClearRecentSearches={onClearRecentSearches}
          onRemoveRecentSearch={onRemoveRecentSearch}
          matchCount={matchCount}
          activeMatchIndex={activeMatchIndex}
          onNavigateMatch={onNavigateMatch}
          presentation="fullscreen"
        />
      </main>
    </section>
  );
}

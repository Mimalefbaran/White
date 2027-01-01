import { useEffect, useState } from "react";
import type { SearchResultDto } from "../../shared/ipc";
import { FullScreenSearch } from "./FullScreenSearch";
import type { SearchFilter, SearchNoteResult } from "./SearchPanel";

interface SearchDialogProps {
  onClose: () => void;
  onSelectNote: (noteId: string) => void;
}

/** Connects the existing search-view presentation to the local search service. */
export function SearchDialog({ onClose, onSelectNote }: SearchDialogProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResultDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<SearchFilter>("all");

  useEffect(() => {
    const value = query.trim();
    if (!value) {
      setResults([]);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      window.kos.searchNotes(value).then((matches) => {
        if (!cancelled) setResults(matches);
      }).catch((cause: unknown) => {
        if (!cancelled) {
          setResults([]);
          setError(cause instanceof Error ? cause.message : "Search could not be completed.");
        }
      }).finally(() => {
        if (!cancelled) setLoading(false);
      });
    }, 140);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const viewResults: SearchNoteResult[] = results.map((result) => ({
    id: result.itemId,
    title: result.title,
    excerpt: result.snippet.replace(/[\uE000\uE001]/g, ""),
    matchCount: 1,
  }));

  return (
    <div data-testid="search-dialog-backdrop">
      <FullScreenSearch
        query={query}
        results={viewResults}
        activeFilter={filter}
        selectedResultId=""
        loading={loading}
        error={error}
        onQueryChange={setQuery}
        onFilterChange={setFilter}
        onOpenResult={onSelectNote}
        recentSearches={[]}
        onSelectRecentSearch={setQuery}
        onClearRecentSearches={() => undefined}
        onRemoveRecentSearch={() => undefined}
        matchCount={0}
        activeMatchIndex={0}
        onNavigateMatch={() => undefined}
        onClose={onClose}
      />
    </div>
  );
}

import { useEffect, useState } from "react";
import type { SearchResultDto } from "../../shared/ipc";
import {
  addRecentSearch,
  removeRecentSearch,
} from "../search-history.js";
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
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    window.kos.getRecentSearches().then((queries) => {
      if (!cancelled) setRecentSearches(queries);
    }).catch((cause: unknown) => {
      // History is optional; its absence must never block searching notes.
      console.warn("[search] Could not load recent searches:", cause);
    }).finally(() => {
      if (!cancelled) setHistoryLoaded(true);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!historyLoaded) return;
    window.kos.saveRecentSearches(recentSearches).catch((cause: unknown) => {
      console.warn("[search] Could not save recent searches:", cause);
    });
  }, [recentSearches, historyLoaded]);

  useEffect(() => {
    const normalizedQuery = query.trim().replace(/\s+/gu, " ");
    if (!normalizedQuery) return;
    const timer = window.setTimeout(() => {
      setRecentSearches((current) => addRecentSearch(current, normalizedQuery));
    }, 650);
    return () => window.clearTimeout(timer);
  }, [query]);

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
    setResults([]);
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
    matchCount: result.matchCount,
  }));

  return (
    <div
      data-testid="search-dialog-backdrop"
      data-query={query}
      data-result-count={results.length}
      data-loading={String(loading)}
      data-error={error ?? ""}
    >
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
        recentSearches={recentSearches}
        onSelectRecentSearch={setQuery}
        onClearRecentSearches={() => setRecentSearches([])}
        onRemoveRecentSearch={(recent) => setRecentSearches((current) => removeRecentSearch(current, recent))}
        matchCount={0}
        activeMatchIndex={0}
        onNavigateMatch={() => undefined}
        onClose={onClose}
      />
    </div>
  );
}

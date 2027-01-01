import { useEffect, useState } from "react";
import type { SearchResultDto } from "../../shared/ipc";
import {
  addRecentSearch,
  MAX_RECENT_SEARCHES,
  parseRecentSearches,
  RECENT_SEARCHES_STORAGE_KEY,
  removeRecentSearch,
} from "../search-history.js";
import { normalizeSearchText } from "@kos/domain/search";
import { FullScreenSearch } from "./FullScreenSearch";
import type { SearchFilter, SearchNoteResult } from "./SearchPanel";

interface SearchDialogProps {
  onClose: () => void;
  onSelectNote: (noteId: string) => void;
}

/*
 * Search dialogs unmount when a result is opened. Keep one renderer-level
 * write queue so an older save cannot finish after a newer one and overwrite
 * it. Reads also wait for queued writes, including writes from a just-closed
 * dialog, before they hydrate the next instance.
 */
let recentSearchWriteQueue: Promise<void> = Promise.resolve();

function loadPersistedRecentSearches(): Promise<string[]> {
  return recentSearchWriteQueue
    .catch(() => undefined)
    .then(() => window.kos.getRecentSearches());
}

function persistRecentSearches(queries: readonly string[]): Promise<void> {
  const nextQueries = [...queries];
  const write = recentSearchWriteQueue
    .catch(() => undefined)
    .then(() => window.kos.saveRecentSearches(nextQueries));
  recentSearchWriteQueue = write.catch(() => undefined);
  return write;
}

/** Connects the existing search-view presentation to the local search service. */
export function SearchDialog({ onClose, onSelectNote }: SearchDialogProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResultDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<SearchFilter>("all");
  const [history, setHistory] = useState<{
    loaded: boolean;
    canPersist: boolean;
    queries: string[];
  }>({
    loaded: false,
    canPersist: false,
    queries: [],
  });
  const recentSearches = history.queries;

  useEffect(() => {
    let cancelled = false;
    const legacyHistory = (() => {
      try {
        return parseRecentSearches(window.localStorage.getItem(RECENT_SEARCHES_STORAGE_KEY));
      } catch {
        return [];
      }
    })();
    loadPersistedRecentSearches().then((queries) => {
      if (!cancelled) {
        setHistory((current) => {
          const merged = [...current.queries];
          for (const query of [...queries, ...legacyHistory]) {
            const key = normalizeSearchText(query);
            if (key && !merged.some((item) => normalizeSearchText(item) === key)) merged.push(query);
          }
          return { loaded: true, canPersist: true, queries: merged.slice(0, MAX_RECENT_SEARCHES) };
        });
      }
    }).catch((cause: unknown) => {
      // History is optional; its absence must never block searching notes.
      console.warn("[search] Could not load recent searches:", cause);
      if (!cancelled) {
        setHistory((current) => ({
          loaded: true,
          canPersist: false,
          queries: [...current.queries, ...legacyHistory].slice(0, MAX_RECENT_SEARCHES),
        }));
      }
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!history.loaded || !history.canPersist) return;
    persistRecentSearches(history.queries).then(() => {
      try {
        // Keep the legacy copy until the encrypted workspace write succeeds.
        window.localStorage.removeItem(RECENT_SEARCHES_STORAGE_KEY);
      } catch {
        // A stale legacy copy is harmless; it will be merged and retried next time.
      }
    }).catch((cause: unknown) => {
      console.warn("[search] Could not save recent searches:", cause);
    });
  }, [history]);

  useEffect(() => {
    const normalizedQuery = query.trim().replace(/\s+/gu, " ");
    if (!normalizedQuery) return;
    const timer = window.setTimeout(() => {
      setHistory((current) => ({
        ...current,
        queries: addRecentSearch(current.queries, normalizedQuery),
      }));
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
      data-history-loaded={String(history.loaded)}
      data-recent-search-count={recentSearches.length}
      data-recent-searches={JSON.stringify(recentSearches)}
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
        onClearRecentSearches={() => setHistory((current) => ({ ...current, queries: [] }))}
        onRemoveRecentSearch={(recent) => setHistory((current) => ({
          ...current,
          queries: removeRecentSearch(current.queries, recent),
        }))}
        matchCount={0}
        activeMatchIndex={0}
        onNavigateMatch={() => undefined}
        onClose={onClose}
      />
    </div>
  );
}

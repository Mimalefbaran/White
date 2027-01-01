import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, FileText, History, Search, X } from "lucide-react";
import type { SearchNoteDto } from "../../shared/ipc";
import { Glyph } from "./Glyph";
import { findTextHighlightRanges } from "../search-highlight";

export type SearchFilter = "all" | "pages" | "canvases";
type SearchPresentation = "panel" | "fullscreen";

const FILTERS: readonly { id: SearchFilter; label: string }[] = [
  { id: "all", label: "All results" },
  { id: "pages", label: "Pages" },
  { id: "canvases", label: "Canvases" },
];

interface SearchPanelProps {
  query: string;
  results: readonly SearchNoteDto[];
  activeFilter: SearchFilter;
  selectedResultId: string;
  loading: boolean;
  error: string | null;
  onFilterChange: (filter: SearchFilter) => void;
  onOpenResult: (id: string) => void;
  recentSearches: readonly string[];
  onSelectRecentSearch: (query: string) => void;
  onClearRecentSearches: () => void;
  onRemoveRecentSearch: (query: string) => void;
  matchCount: number;
  activeMatchIndex: number;
  onNavigateMatch: (direction: -1 | 1) => void;
  presentation?: SearchPresentation;
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const ranges = findTextHighlightRanges(text, query);
  if (ranges.length === 0) return <>{text}</>;

  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const [index, range] of ranges.entries()) {
    if (range.from > cursor) parts.push(text.slice(cursor, range.from));
    parts.push(
      <mark className="search-result__match" key={index}>
        {text.slice(range.from, range.to)}
      </mark>,
    );
    cursor = range.to;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}

export function SearchPanel({
  query,
  results,
  activeFilter,
  selectedResultId,
  loading,
  error,
  onFilterChange,
  onOpenResult,
  recentSearches,
  onSelectRecentSearch,
  onClearRecentSearches,
  onRemoveRecentSearch,
  matchCount,
  activeMatchIndex,
  onNavigateMatch,
  presentation = "panel",
}: SearchPanelProps) {
  // The current domain stores notes only; notes appear under Pages. Canvas
  // records become searchable here when that domain feature is introduced.
  const visibleResults = activeFilter === "canvases" ? [] : results;
  const [sortOrder, setSortOrder] = useState<"best" | "recent">("best");
  const sortedResults = [...visibleResults].sort((a, b) =>
    sortOrder === "recent"
      ? b.updatedHlc.localeCompare(a.updatedHlc)
      : b.matchCount - a.matchCount || b.updatedHlc.localeCompare(a.updatedHlc),
  );
  const showResultSummary = query.trim().length > 0;
  const showRecentSearches = !query.trim() && recentSearches.length > 0;
  const showFullscreenEmptyState = presentation === "fullscreen" &&
    query.trim().length > 0 && !loading && !error && visibleResults.length === 0;
  const emptyLabel = activeFilter === "canvases"
    ? "No canvases yet"
    : query.trim()
      ? "No results found"
      : "Type to search your notes";

  return (
    <aside
      className={presentation === "fullscreen" ? "search-panel search-panel--fullscreen" : "search-panel search-panel--floating"}
      aria-label="Search results"
      aria-busy={loading}
    >
      <div className="search-panel__filters" role="tablist" aria-label="Search result type">
        {FILTERS.map((filter) => (
          <button
            key={filter.id}
            type="button"
            role="tab"
            data-filter={filter.id}
            aria-selected={activeFilter === filter.id}
            className={activeFilter === filter.id ? "search-filter search-filter--active" : "search-filter"}
            onClick={() => onFilterChange(filter.id)}
          >
            {filter.label}
          </button>
        ))}
      </div>

      {matchCount > 1 && (
        <div className="search-panel__match-navigation">
          <span className="search-panel__match-position" aria-label="Search match position" aria-live="polite">
            {Math.min(activeMatchIndex + 1, matchCount)} / {matchCount}
          </span>
          <div className="search-panel__match-buttons">
            <button
              type="button"
              className="search-panel__match-button"
              aria-label="Previous match"
              title="Previous match"
              onClick={() => onNavigateMatch(-1)}
            >
              <Glyph icon={ArrowUp} size={15} stroke={1.8} />
            </button>
            <button
              type="button"
              className="search-panel__match-button"
              aria-label="Next match"
              title="Next match"
              onClick={() => onNavigateMatch(1)}
            >
              <Glyph icon={ArrowDown} size={15} stroke={1.8} />
            </button>
          </div>
        </div>
      )}

      {showResultSummary && (
        <div className="search-panel__summary">
          <span className="search-panel__result-total" aria-live="polite">
            {visibleResults.length} {visibleResults.length === 1 ? "result" : "results"}
          </span>
          <label className="search-panel__sort">
            <span className="visually-hidden">Sort search results</span>
            <select
              className="search-panel__sort-select"
              aria-label="Sort search results"
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value as "best" | "recent")}
            >
              <option value="best">Best match first</option>
              <option value="recent">Most recent first</option>
            </select>
            <span className="search-panel__sort-icon" aria-hidden="true">
              <Glyph icon={ChevronDown} size={12} stroke={1.7} />
            </span>
          </label>
        </div>
      )}

      <div className="search-panel__results" role="list">
        {showRecentSearches && (
          <section className="search-panel__recent" aria-label="Recent searches">
            <div className="search-panel__recent-heading">
              <span>RECENT SEARCHES</span>
              <button
                type="button"
                className="search-panel__clear-recent"
                aria-label="Clear recent searches"
                onClick={onClearRecentSearches}
              >
                Clear
              </button>
            </div>
            <div className="search-panel__recent-list" role="list">
              {recentSearches.map((recentSearch) => (
                <div key={recentSearch} className="search-panel__recent-item" data-recent-search={recentSearch} dir="auto">
                  <button type="button" className="search-panel__recent-select" dir="auto" onClick={() => onSelectRecentSearch(recentSearch)} aria-label={`Search again: ${recentSearch}`}>
                    <Glyph icon={History} size={14} stroke={1.7} />
                    <span>{recentSearch}</span>
                  </button>
                  <button type="button" className="search-panel__remove-recent" onClick={() => onRemoveRecentSearch(recentSearch)} aria-label={`Remove recent search: ${recentSearch}`} title="Remove from recent searches">
                    <Glyph icon={X} size={14} stroke={1.8} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
        {error && <p className="search-panel__empty" role="alert">{error}</p>}
        {!error && sortedResults.map((result) => {
          const selected = selectedResultId === result.id;
          return (
            <div className="search-result__item" role="listitem" key={result.id}>
              <button
                type="button"
                className={selected ? "search-result search-result--active" : "search-result"}
                aria-current={selected ? "true" : undefined}
                onClick={() => onOpenResult(result.id)}
              >
                <span className="search-result__heading">
                  <span className="search-result__title">
                    <HighlightedText text={result.title || "Untitled"} query={query} />
                  </span>
                </span>
                <span className="search-result__section">
                  <Glyph icon={FileText} size={12} stroke={1.6} />
                  <HighlightedText text={result.excerpt || "Page"} query={query} />
                </span>
              </button>
            </div>
          );
        })}
        {showFullscreenEmptyState ? (
          <div className="search-panel__empty-state" role="status">
            <span className="search-panel__empty-state-icon">
              <Glyph icon={Search} size={20} />
            </span>
            <p className="search-panel__empty-state-title">
              No results found for “{query}”
            </p>
            <span className="search-panel__empty-state-hint">
              Try a different search item or adjust filters
            </span>
          </div>
        ) : !loading && !error && visibleResults.length === 0 && !showRecentSearches ? (
          <p className="search-panel__empty">{emptyLabel}</p>
        ) : null}
      </div>
    </aside>
  );
}

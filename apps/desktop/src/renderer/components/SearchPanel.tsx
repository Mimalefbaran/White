import { useMemo } from "react";
import { FileText } from "lucide-react";
import type { SearchNoteDto } from "../../shared/ipc";
import { Glyph } from "./Glyph";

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
  presentation?: SearchPresentation;
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const terms = useMemo(
    () => [...new Set(query.trim().split(/\s+/).filter(Boolean))].sort((a, b) => b.length - a.length),
    [query],
  );
  if (terms.length === 0) return <>{text}</>;

  const escapeRegExp = (value: string) => value.replace(/[|\\{}()[\]^$+*?.]/g, "\\$&");
  const pattern = new RegExp("(" + terms.map(escapeRegExp).join("|") + ")", "gi");
  const parts = text.split(pattern);
  return (
    <>
      {parts.map((part, index) => {
        const matched = terms.some((term) => part.toLocaleLowerCase() === term.toLocaleLowerCase());
        return matched
          ? <mark className="search-result__match" key={index}>{part}</mark>
          : <span key={index}>{part}</span>;
      })}
    </>
  );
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
  presentation = "panel",
}: SearchPanelProps) {
  // The current domain stores notes only; notes appear under Pages. Canvas
  // records become searchable here when that domain feature is introduced.
  const visibleResults = activeFilter === "canvases" ? [] : results;
  const emptyLabel = activeFilter === "canvases"
    ? "No canvases yet"
    : query.trim()
      ? "No results found"
      : "Type to search your notes";

  return (
    <aside
      className={presentation === "fullscreen" ? "search-panel search-panel--fullscreen" : "search-panel"}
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

      <div className="search-panel__meta">
        <span>{loading ? "Searching…" : visibleResults.length + (visibleResults.length === 1 ? " result" : " results")}</span>
        <span className="search-panel__sort">{query.trim() ? "Best match first" : "Recently updated"}</span>
      </div>

      <div className="search-panel__results" role="list">
        {error && <p className="search-panel__empty" role="alert">{error}</p>}
        {!error && visibleResults.map((result) => {
          const selected = selectedResultId === result.id;
          return (
            <div className="search-result__item" role="listitem" key={result.id}>
              <button
                type="button"
                className={selected ? "search-result search-result--active" : "search-result"}
                aria-current={selected ? "true" : undefined}
                onClick={() => onOpenResult(result.id)}
              >
                <span className="search-result__title">
                  <HighlightedText text={result.title || "Untitled"} query={query} />
                </span>
                <span className="search-result__section">
                  <Glyph icon={FileText} size={12} stroke={1.6} />
                  <HighlightedText text={result.excerpt || "Page"} query={query} />
                </span>
              </button>
            </div>
          );
        })}
        {!loading && !error && visibleResults.length === 0 && (
          <p className="search-panel__empty">{emptyLabel}</p>
        )}
      </div>
    </aside>
  );
}

import { Glyph } from "./Glyph";
import { FileText, LayoutDashboard } from "lucide-react";

export type SearchFilter = "all" | "pages" | "canvases";
type SearchResultKind = Exclude<SearchFilter, "all">;

interface SearchResult {
  id: string;
  title: string;
  section: string;
  kind: SearchResultKind;
}

/**
 * UI fixture matching the supplied search design. Page/Canvas records and the
 * persisted full-text index are not part of the current domain model yet.
 */
const SEARCH_RESULTS: readonly SearchResult[] = [
  { id: "product-roadmap", title: "Product roadmap", section: "Product / Planning", kind: "pages" },
  { id: "roadmap-workshop", title: "Roadmap workshop", section: "Product / Canvases", kind: "canvases" },
  { id: "engineering-roadmap", title: "Engineering roadmap", section: "Engineering / Planning", kind: "pages" },
  { id: "roadmap-decisions", title: "Roadmap decisions", section: "Product / Meeting notes", kind: "pages" },
  { id: "release-roadmap", title: "Release roadmap", section: "Release planning / Canvases", kind: "canvases" },
];

const FILTERS: readonly { id: SearchFilter; label: string }[] = [
  { id: "all", label: "All results" },
  { id: "pages", label: "Pages" },
  { id: "canvases", label: "Canvases" },
];

interface SearchPanelProps {
  query: string;
  activeFilter: SearchFilter;
  selectedResultId: string;
  onFilterChange: (filter: SearchFilter) => void;
  onSelectResult: (id: string) => void;
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  // The initial fixture mirrors the green "roadmap" match in the reference.
  const term = query.trim() || "roadmap";
  const start = text.toLocaleLowerCase().indexOf(term.toLocaleLowerCase());
  if (start < 0) return <>{text}</>;

  const end = start + term.length;
  return (
    <>
      {text.slice(0, start)}
      <mark className="search-result__match">{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

export function SearchPanel({
  query,
  activeFilter,
  selectedResultId,
  onFilterChange,
  onSelectResult,
}: SearchPanelProps) {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const results = SEARCH_RESULTS.filter((result) => {
    const matchesFilter = activeFilter === "all" || result.kind === activeFilter;
    const searchableText = (result.title + " " + result.section).toLocaleLowerCase();
    return matchesFilter && (normalizedQuery === "" || searchableText.includes(normalizedQuery));
  });

  return (
    <aside className="search-panel" aria-label="Search results">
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
        <span>{results.length} {results.length === 1 ? "result" : "results"}</span>
        <span className="search-panel__sort">Best match first</span>
      </div>

      <div className="search-panel__results" role="list">
        {results.map((result) => {
          const selected = selectedResultId === result.id;
          const ResultIcon = result.kind === "pages" ? FileText : LayoutDashboard;
          return (
            <div className="search-result__item" role="listitem" key={result.id}>
              <button
                type="button"
                className={selected ? "search-result search-result--active" : "search-result"}
                aria-current={selected ? "true" : undefined}
                onClick={() => onSelectResult(result.id)}
              >
                <span className="search-result__title">
                  <HighlightedText text={result.title} query={query} />
                </span>
                <span className="search-result__section">
                  <Glyph icon={ResultIcon} size={12} stroke={1.6} />
                  {result.section}
                </span>
              </button>
            </div>
          );
        })}
        {results.length === 0 && (
          <p className="search-panel__empty">No results found</p>
        )}
      </div>
    </aside>
  );
}

import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import type { SearchResultDto } from "../../shared/ipc";
import { Glyph } from "./Glyph";

interface SearchDialogProps {
  onClose: () => void;
  onSelectNote: (noteId: string) => void;
}

function renderSnippet(snippet: string) {
  return snippet.split(/(\uE000.*?\uE001)/g).map((part, index) => {
    if (part.startsWith("\uE000") && part.endsWith("\uE001")) {
      return <mark key={index}>{part.slice(1, -1)}</mark>;
    }
    return part;
  });
}

export function SearchDialog({ onClose, onSelectNote }: SearchDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResultDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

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
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "Enter" && results.length > 0) {
        const target = event.target;
        if (target instanceof HTMLInputElement) {
          event.preventDefault();
          onSelectNote(results[0]!.itemId);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, onSelectNote, results]);

  return (
    <div
      className="search-dialog-backdrop"
      data-testid="search-dialog-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="search-dialog" role="dialog" aria-modal="true" aria-label="Search notes" data-testid="search-dialog">
        <div className="search-dialog__input-row">
          <Glyph icon={Search} size={18} />
          <input
            ref={inputRef}
            type="search"
            role="searchbox"
            aria-label="Search notes"
            maxLength={256}
            placeholder="Search titles and note content…"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
          <button type="button" className="search-dialog__close" aria-label="Close search" onClick={onClose}>
            <Glyph icon={X} size={17} />
          </button>
        </div>
        <div className="search-dialog__results" aria-live="polite">
          {!query.trim() && <p className="search-dialog__hint">Search runs locally across note titles and content.</p>}
          {loading && <p className="search-dialog__state">Searching…</p>}
          {error && <p className="search-dialog__error" role="alert">{error}</p>}
          {!loading && !error && query.trim() && results.length === 0 && (
            <p className="search-dialog__state">No matching notes found.</p>
          )}
          {results.length > 0 && (
            <ul role="listbox" aria-label="Search results">
              {results.map((result) => (
                <li key={result.itemId}>
                  <button
                    type="button"
                    role="option"
                    aria-selected="false"
                    className="search-dialog__result"
                    data-testid="search-result"
                    onClick={() => onSelectNote(result.itemId)}
                  >
                    <span className="search-dialog__result-title">{result.title.trim() || "Untitled"}</span>
                    <span className="search-dialog__result-snippet">{renderSnippet(result.snippet || "")}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="search-dialog__footer">
          <span>Enter to open the first result · Esc to close</span>
        </div>
      </section>
    </div>
  );
}

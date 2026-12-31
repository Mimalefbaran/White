import { useCallback, useEffect, useState } from "react";
import type { TrashNoteDto } from "../../shared/ipc";

interface TrashPageProps {
  onOpenRestored: (noteId: string) => Promise<void>;
}

export function TrashPage({ onOpenRestored }: TrashPageProps) {
  const [items, setItems] = useState<TrashNoteDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await window.kos.listTrash());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load Trash.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const restore = async (noteId: string) => {
    setBusyId(noteId);
    setError(null);
    try {
      const restored = await window.kos.restoreNote(noteId);
      if (!restored) {
        await refresh();
        return;
      }
      setItems((current) => current.filter((item) => item.id !== noteId));
      await onOpenRestored(noteId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not restore this note.");
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="trash-page" aria-labelledby="trash-heading">
      <header className="trash-page__header">
        <div>
          <h1 id="trash-heading">Trash</h1>
          <p>Deleted notes stay here until you restore them.</p>
        </div>
        <span className="trash-page__count">{items.length}</span>
      </header>

      {error && <p className="trash-page__error" role="alert">{error}</p>}
      {loading ? (
        <p className="trash-page__empty" role="status">Loading Trash…</p>
      ) : items.length === 0 ? (
        <p className="trash-page__empty">Trash is empty.</p>
      ) : (
        <ul className="trash-list">
          {items.map((item) => (
            <li className="trash-list__item" key={item.id}>
              <div className="trash-list__copy">
                <span className="trash-list__title">{item.title.trim() || "Untitled"}</span>
                <span className="trash-list__meta">Deleted note</span>
              </div>
              <button
                type="button"
                className="trash-list__restore"
                disabled={busyId !== null}
                onClick={() => void restore(item.id)}
              >
                {busyId === item.id ? "Restoring…" : "Restore"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

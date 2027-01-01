import { useCallback, useEffect, useState } from "react";
import type { TrashNoteDto } from "../../shared/ipc";

type TrashLanguage = "en" | "fa";

interface TrashPageProps {
  onOpenRestored: (noteId: string) => Promise<void>;
  language: TrashLanguage;
}

const COPY = {
  en: {
    heading: "Recycle Bin",
    description: "Deleted notes stay here until you restore them.",
    loadError: "Could not load the Recycle Bin.",
    restoreError: "Could not restore this note.",
    loading: "Loading Recycle Bin…",
    empty: "Recycle Bin is empty.",
    deleted: "Deleted note",
    restore: "Restore",
    restoring: "Restoring…",
  },
  fa: {
    heading: "سطل بازیافت",
    description: "یادداشت‌های حذف‌شده تا زمان بازگردانی در اینجا می‌مانند.",
    loadError: "بارگذاری سطل بازیافت ممکن نشد.",
    restoreError: "بازگردانی این یادداشت ممکن نشد.",
    loading: "در حال بارگذاری سطل بازیافت…",
    empty: "سطل بازیافت خالی است.",
    deleted: "یادداشت حذف‌شده",
    restore: "بازگردانی",
    restoring: "در حال بازگردانی…",
  },
} as const;

export function TrashPage({ onOpenRestored, language }: TrashPageProps) {
  const t = COPY[language];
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
      setError(cause instanceof Error ? cause.message : t.loadError);
    } finally {
      setLoading(false);
    }
  }, [t.loadError]);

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
      setError(cause instanceof Error ? cause.message : t.restoreError);
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="trash-page" aria-labelledby="trash-heading">
      <header className="trash-page__header">
        <div>
          <h1 id="trash-heading">{t.heading}</h1>
          <p>{t.description}</p>
        </div>
        <span className="trash-page__count">{items.length}</span>
      </header>

      {error && <p className="trash-page__error" role="alert">{error}</p>}
      {loading ? (
        <p className="trash-page__empty" role="status">{t.loading}</p>
      ) : items.length === 0 ? (
        <p className="trash-page__empty">{t.empty}</p>
      ) : (
        <ul className="trash-list">
          {items.map((item) => (
            <li className="trash-list__item" key={item.id}>
              <div className="trash-list__copy">
                <span className="trash-list__title">{item.title.trim() || "Untitled"}</span>
                <span className="trash-list__meta">{t.deleted}</span>
              </div>
              <button
                type="button"
                className="trash-list__restore"
                disabled={busyId !== null}
                onClick={() => void restore(item.id)}
              >
                {busyId === item.id ? t.restoring : t.restore}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

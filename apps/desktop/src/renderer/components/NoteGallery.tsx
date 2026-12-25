import { useEffect, useMemo, useState } from "react";
import type { GalleryNoteDto } from "../../shared/ipc";
import { LockedImageFocusView } from "./LockedImageFocusView";
import {
  collectGalleryImages,
  filterGalleryImages,
  type GalleryTimeFilter,
} from "./gallery-model";

interface NoteGalleryProps {
  currentNote: GalleryNoteDto;
}

const FILTERS: ReadonlyArray<{ value: GalleryTimeFilter; label: string }> = [
  { value: "recent", label: "Recent" },
  { value: "month", label: "1 month ago" },
  { value: "older", label: "3 month ago" },
];

export function NoteGallery({ currentNote }: NoteGalleryProps) {
  const [notes, setNotes] = useState<GalleryNoteDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<GalleryTimeFilter>("recent");
  const [viewerImageId, setViewerImageId] = useState<string | null>(null);
  const [unavailableImageKeys, setUnavailableImageKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [now] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    window.kos.listNotes()
      .then((result) => {
        if (!cancelled) setNotes(result);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "Could not load note images.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const allNotes = useMemo(() => {
    const byId = new Map(notes.map((note) => [note.id, note]));
    // Include unsaved edits from the currently open note so its latest images
    // appear immediately, without waiting for the autosave IPC round-trip.
    // Keep the persisted timestamp so date filters remain meaningful.
    const savedCurrentNote = byId.get(currentNote.id);
    byId.set(
      currentNote.id,
      savedCurrentNote
        ? { ...currentNote, updatedAt: savedCurrentNote.updatedAt }
        : currentNote,
    );
    return Array.from(byId.values());
  }, [currentNote, notes]);

  const allImages = useMemo(() => collectGalleryImages(allNotes), [allNotes]);
  const visibleImages = useMemo(
    () => filterGalleryImages(allImages, activeFilter, now),
    [activeFilter, allImages, now],
  );
  const viewerImages = useMemo(() => allImages.map((item) => item.image), [allImages]);
  const activeViewerIndex = allImages.findIndex((item) => item.image.id === viewerImageId);
  const activeViewerItem = activeViewerIndex >= 0 ? allImages[activeViewerIndex] : null;
  const activeViewerImage = activeViewerItem?.image ?? null;

  const selectViewerImage = (imageId: string) => {
    setViewerImageId(imageId);
  };
  const moveViewer = (offset: -1 | 1) => {
    const target = allImages[activeViewerIndex + offset];
    if (target) setViewerImageId(target.image.id);
  };
  const markImageUnavailable = (key: string) => {
    setUnavailableImageKeys((current) => {
      if (current.has(key)) return current;
      const next = new Set(current);
      next.add(key);
      return next;
    });
  };
  const markImageAvailable = (key: string) => {
    setUnavailableImageKeys((current) => {
      if (!current.has(key)) return current;
      const next = new Set(current);
      next.delete(key);
      return next;
    });
  };

  return (
    <section className="gallery" aria-label="Photos">
      <header className="gallery__header">
        <h1>Photos</h1>
        <div className="gallery__filters" role="tablist" aria-label="Filter photos by date">
          {FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              role="tab"
              aria-selected={activeFilter === filter.value}
              className={activeFilter === filter.value ? "gallery__filter is-active" : "gallery__filter"}
              onClick={() => setActiveFilter(filter.value)}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </header>

      {loading ? (
        <div className="gallery__status" role="status">Loading photos…</div>
      ) : loadError ? (
        <div className="gallery__status gallery__status--error" role="alert">{loadError}</div>
      ) : visibleImages.length === 0 ? (
        <div className="gallery__status">No photos in this time range.</div>
      ) : (
        <div className="gallery__grid">
          {visibleImages.map((item) => {
            const image = item.image;
            const displayWidth = image.rotation === 90 || image.rotation === 270 ? image.height : image.width;
            const displayHeight = image.rotation === 90 || image.rotation === 270 ? image.width : image.height;
            return (
              <button
                key={item.key}
                type="button"
                className="gallery__tile"
                data-image-id={image.id}
                aria-label={`Open photo from note ${item.noteTitle}: ${image.alt || "Image"}`}
                onClick={() => setViewerImageId(image.id)}
              >
                <img
                  src={image.src}
                  alt={image.alt}
                  loading="lazy"
                  decoding="async"
                  style={{
                    aspectRatio: displayWidth + " / " + displayHeight,
                    objectPosition: `${image.crop?.x ?? 50}% ${image.crop?.y ?? 50}%`,
                    transform: `rotate(${image.rotation ?? 0}deg) scaleX(${image.flipX ? -1 : 1}) scaleY(${image.flipY ? -1 : 1})`,
                    visibility: unavailableImageKeys.has(item.key) ? "hidden" : "visible",
                  }}
                  onError={() => markImageUnavailable(item.key)}
                  onLoad={() => markImageAvailable(item.key)}
                />
                {unavailableImageKeys.has(item.key) && (
                  <span className="gallery__unavailable" aria-hidden="true">×</span>
                )}
                <span className="gallery__tile-meta">
                  <span>{item.noteTitle}</span>
                  {image.caption?.trim() ? <span>{image.caption}</span> : null}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {activeViewerImage && (
        <LockedImageFocusView
          image={activeViewerImage}
          images={viewerImages}
          sourceSize={{ width: activeViewerImage.width, height: activeViewerImage.height }}
          viewerLabel="Gallery image viewer"
          filmstripLabel="Gallery images"
          showFilmstrip
          onClose={() => setViewerImageId(null)}
          onPrevious={() => moveViewer(-1)}
          onNext={() => moveViewer(1)}
          onSelectImage={selectViewerImage}
        />
      )}
    </section>
  );
}

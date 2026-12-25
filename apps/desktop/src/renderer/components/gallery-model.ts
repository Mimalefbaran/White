import type { NotePageImage } from "@kos/domain";
import type { GalleryNoteDto } from "../../shared/ipc";

export type GalleryTimeFilter = "recent" | "month" | "older";

export interface GalleryImageItem {
  key: string;
  image: NotePageImage;
  noteId: string;
  noteTitle: string;
  updatedAt: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function legacyBannerImage(note: GalleryNoteDto): NotePageImage {
  const banner = note.banner;
  if (!banner) throw new Error("A legacy banner is required");
  const width = banner.layout === "vertical" ? banner.width ?? 233 : 640;
  const height = banner.layout === "vertical" ? 640 : banner.height ?? 250;
  return {
    id: "legacy-banner-" + note.id,
    src: banner.src,
    alt: banner.alt,
    x: 0,
    y: 0,
    width,
    height,
    crop: banner.crop ?? { x: 50, y: 50, zoom: 1 },
    banner: {
      layout: banner.layout,
      ...(banner.layout === "vertical" ? { side: banner.side ?? "left" } : {}),
    },
  };
}

/** Flattens every saved note image, including a not-yet-migrated legacy banner. */
export function collectGalleryImages(notes: readonly GalleryNoteDto[]): GalleryImageItem[] {
  return notes
    .flatMap((note) => {
      const images = [...note.images];
      if (note.banner && !images.some((image) => image.src === note.banner?.src)) {
        images.push(legacyBannerImage(note));
      }
      return images.map((image): GalleryImageItem => ({
        key: note.id + ":" + image.id,
        image,
        noteId: note.id,
        noteTitle: note.title.trim() || "Untitled",
        updatedAt: note.updatedAt,
      }));
    })
    .sort((left, right) => right.updatedAt - left.updatedAt || left.key.localeCompare(right.key));
}

/**
 * Date filters use the last-modified timestamp of the owning note because
 * page-image records do not currently carry independent creation timestamps.
 */
export function filterGalleryImages(
  images: readonly GalleryImageItem[],
  filter: GalleryTimeFilter,
  now: number,
): GalleryImageItem[] {
  return images.filter(({ updatedAt }) => {
    const age = Math.max(0, now - updatedAt);
    if (filter === "recent") return age < 30 * DAY_MS;
    if (filter === "month") return age >= 30 * DAY_MS && age < 90 * DAY_MS;
    return age >= 90 * DAY_MS;
  });
}

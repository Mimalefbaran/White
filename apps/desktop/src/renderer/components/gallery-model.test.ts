import { describe, expect, it } from "vitest";
import type { NotePageImage } from "@kos/domain";
import type { GalleryNoteDto } from "../../shared/ipc";
import { collectGalleryImages, filterGalleryImages } from "./gallery-model";

const DAY_MS = 24 * 60 * 60 * 1000;

function image(id: string, src = "data:image/png;base64,AA=="): NotePageImage {
  return {
    id,
    src,
    alt: id,
    x: 0,
    y: 0,
    width: 120,
    height: 80,
  };
}

function note(overrides: Partial<GalleryNoteDto> & Pick<GalleryNoteDto, "id" | "updatedAt">): GalleryNoteDto {
  return {
    id: overrides.id,
    title: overrides.title ?? overrides.id,
    images: overrides.images ?? [],
    updatedAt: overrides.updatedAt,
    ...(overrides.banner ? { banner: overrides.banner } : {}),
  };
}

describe("collectGalleryImages", () => {
  it("collects images from every note and sorts most recently changed notes first", () => {
    const notes = [
      note({ id: "older", updatedAt: 100, images: [image("old-image")] }),
      note({ id: "newer", updatedAt: 300, images: [image("new-image-1"), image("new-image-2")] }),
    ];

    expect(collectGalleryImages(notes).map((item) => item.key)).toEqual([
      "newer:new-image-1",
      "newer:new-image-2",
      "older:old-image",
    ]);
  });

  it("includes a legacy banner once when it has not yet been migrated", () => {
    const bannerSrc = "data:image/png;base64,AA==";
    const legacy = note({
      id: "legacy",
      updatedAt: 200,
      banner: { layout: "horizontal", src: bannerSrc, alt: "Cover" },
    });
    const migrated = note({
      id: "migrated",
      updatedAt: 100,
      images: [{ ...image("banner-image", bannerSrc), banner: { layout: "horizontal" } }],
      banner: { layout: "horizontal", src: bannerSrc, alt: "Cover" },
    });

    const items = collectGalleryImages([legacy, migrated]);
    expect(items).toHaveLength(2);
    expect(items[0]?.image.id).toBe("legacy-banner-legacy");
    expect(items[1]?.image.id).toBe("banner-image");
  });
});

describe("filterGalleryImages", () => {
  const now = 120 * DAY_MS;
  const items = collectGalleryImages([
    note({ id: "recent", updatedAt: now - 7 * DAY_MS, images: [image("a")] }),
    note({ id: "month", updatedAt: now - 45 * DAY_MS, images: [image("b")] }),
    note({ id: "older", updatedAt: now - 100 * DAY_MS, images: [image("c")] }),
  ]);

  it("filters recent, one-month and three-month photo groups", () => {
    expect(filterGalleryImages(items, "recent", now).map((item) => item.image.id)).toEqual(["a"]);
    expect(filterGalleryImages(items, "month", now).map((item) => item.image.id)).toEqual(["b"]);
    expect(filterGalleryImages(items, "older", now).map((item) => item.image.id)).toEqual(["c"]);
  });
});

import { describe, expect, it } from "vitest";
import {
  isNotePageImage,
  isNotePageImageBanner,
  MAX_NOTE_PAGE_IMAGE_BORDER_RADIUS,
  MAX_NOTE_PAGE_IMAGE_CAPTION_LENGTH,
} from "./page-image.js";

const baseImage = {
  id: "image-1",
  src: "data:image/png;base64,AA==",
  alt: "Banner fixture",
  x: 0,
  y: 0,
  width: 480,
  height: 250,
};

describe("page image banner metadata", () => {
  it("keeps legacy free-positioned page images valid", () => {
    expect(isNotePageImage(baseImage)).toBe(true);
  });

  it("accepts and validates optional image captions independently of alt text", () => {
    expect(isNotePageImage({ ...baseImage, caption: "A visible caption" })).toBe(true);
    expect(isNotePageImage({ ...baseImage, caption: "" })).toBe(true);
    expect(isNotePageImage({
      ...baseImage,
      caption: "x".repeat(MAX_NOTE_PAGE_IMAGE_CAPTION_LENGTH),
    })).toBe(true);
    expect(isNotePageImage({
      ...baseImage,
      caption: "x".repeat(MAX_NOTE_PAGE_IMAGE_CAPTION_LENGTH + 1),
    })).toBe(false);
    expect(isNotePageImage({ ...baseImage, caption: 42 })).toBe(false);
    expect(isNotePageImage({ ...baseImage, alt: "Accessible description" })).toBe(true);
  });

  it("accepts BLAKE3 blob references and rejects malformed references", () => {
    expect(isNotePageImage({ ...baseImage, src: "blob:" + "a".repeat(64) })).toBe(true);
    expect(isNotePageImage({ ...baseImage, src: "blob:not-a-hash" })).toBe(false);
  });

  it("accepts four finite, non-negative corner radii within the image-size ceiling", () => {
    expect(isNotePageImage({
      ...baseImage,
      borderRadius: { topLeft: 12, topRight: 0, bottomRight: 24, bottomLeft: 1 },
    })).toBe(true);
    expect(isNotePageImage({
      ...baseImage,
      borderRadius: { topLeft: -1, topRight: 0, bottomRight: 0, bottomLeft: 0 },
    })).toBe(false);
    expect(isNotePageImage({
      ...baseImage,
      borderRadius: { topLeft: Number.NaN, topRight: 0, bottomRight: 0, bottomLeft: 0 },
    })).toBe(false);
    expect(isNotePageImage({
      ...baseImage,
      borderRadius: {
        topLeft: MAX_NOTE_PAGE_IMAGE_BORDER_RADIUS + 1,
        topRight: 0,
        bottomRight: 0,
        bottomLeft: 0,
      },
    })).toBe(false);
    expect(isNotePageImage({ ...baseImage, borderRadius: 12 })).toBe(false);
  });

  it("accepts an optional boolean lock state", () => {
    expect(isNotePageImage({ ...baseImage, locked: true })).toBe(true);
    expect(isNotePageImage({ ...baseImage, locked: false })).toBe(true);
    expect(isNotePageImage({ ...baseImage, locked: "locked" })).toBe(false);
  });


  it("accepts quarter-turn rotations and optional flip transforms", () => {
    expect(isNotePageImage({ ...baseImage, rotation: 90 })).toBe(true);
    expect(isNotePageImage({ ...baseImage, rotation: 180 })).toBe(true);
    expect(isNotePageImage({ ...baseImage, rotation: 270 })).toBe(true);
    expect(isNotePageImage({ ...baseImage, rotation: 45 })).toBe(false);
    expect(isNotePageImage({ ...baseImage, rotation: -90 })).toBe(false);
    expect(isNotePageImage({ ...baseImage, rotation: 360 })).toBe(false);
    expect(isNotePageImage({ ...baseImage, flipX: true, flipY: false })).toBe(true);
    expect(isNotePageImage({ ...baseImage, flipX: "yes" })).toBe(false);
    expect(isNotePageImage({ ...baseImage, flipY: 1 })).toBe(false);
  });

  it("accepts horizontal banners without a side", () => {
    expect(isNotePageImageBanner({ layout: "horizontal" })).toBe(true);
    expect(isNotePageImage({ ...baseImage, banner: { layout: "horizontal" } })).toBe(true);
  });

  it("accepts vertical banners on either side", () => {
    expect(isNotePageImageBanner({ layout: "vertical", side: "left" })).toBe(true);
    expect(isNotePageImageBanner({ layout: "vertical", side: "right" })).toBe(true);
  });

  it("rejects unsupported layouts and side values", () => {
    expect(isNotePageImageBanner({ layout: "diagonal" })).toBe(false);
    expect(isNotePageImageBanner({ layout: "horizontal", side: "left" })).toBe(false);
    expect(isNotePageImageBanner({ layout: "vertical", side: "center" })).toBe(false);
    expect(isNotePageImage({ ...baseImage, banner: { layout: "vertical", side: "center" } })).toBe(false);
  });
});

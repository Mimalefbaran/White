import { describe, expect, it } from "vitest";
import { isNotePageImage, isNotePageImageBanner } from "./page-image.js";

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

describe("page image layer metadata", () => {
  it("accepts persistent lock, visibility, and group state", () => {
    expect(isNotePageImage({
      ...baseImage, locked: true, hidden: true, groupId: "group-1",
    })).toBe(true);
  });

  it("rejects malformed layer metadata", () => {
    expect(isNotePageImage({ ...baseImage, locked: "yes" })).toBe(false);
    expect(isNotePageImage({ ...baseImage, hidden: 1 })).toBe(false);
    expect(isNotePageImage({ ...baseImage, groupId: "" })).toBe(false);
    expect(isNotePageImage({ ...baseImage, groupId: "x".repeat(129) })).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import type { NotePageImage } from "@kos/domain";
import { getPageImageLayerIndex, reorderPageImageLayers } from "./page-image-layers";

function image(id: string, banner?: NotePageImage["banner"]): NotePageImage {
  return {
    id,
    src: "data:image/png;base64,AA==",
    alt: id,
    x: 0,
    y: 0,
    width: 80,
    height: 60,
    ...(banner ? { banner } : {}),
  };
}

describe("page image layer order", () => {
  it("uses array order as back-to-front order for free images", () => {
    const images = [image("back"), image("middle"), image("front")];
    expect(getPageImageLayerIndex(images, "back")).toBe(0);
    expect(getPageImageLayerIndex(images, "middle")).toBe(1);
    expect(getPageImageLayerIndex(images, "front")).toBe(2);
  });

  it("moves an image one layer forward or backward", () => {
    const images = [image("back"), image("middle"), image("front")];
    expect(reorderPageImageLayers(images, "back", "bring-forward").map((item) => item.id))
      .toEqual(["middle", "back", "front"]);
    expect(reorderPageImageLayers(images, "middle", "send-backward").map((item) => item.id))
      .toEqual(["middle", "back", "front"]);
  });

  it("moves an image directly to the front or back", () => {
    const images = [image("back"), image("middle"), image("front")];
    expect(reorderPageImageLayers(images, "back", "bring-to-front").map((item) => item.id))
      .toEqual(["middle", "front", "back"]);
    expect(reorderPageImageLayers(images, "front", "send-to-back").map((item) => item.id))
      .toEqual(["front", "back", "middle"]);
  });

  it("preserves banner slots while reordering free images", () => {
    const banner = image("banner", { layout: "vertical", side: "right" });
    const images = [image("back"), banner, image("front")];
    const reordered = reorderPageImageLayers(images, "back", "bring-to-front");
    expect(reordered.map((item) => item.id)).toEqual(["front", "banner", "back"]);
    expect(reordered[1]).toBe(banner);
    expect(getPageImageLayerIndex(reordered, "back")).toBe(1);
    expect(getPageImageLayerIndex(reordered, "front")).toBe(0);
  });

  it("leaves a banner and boundary moves unchanged", () => {
    const images = [image("back"), image("banner", { layout: "horizontal" })];
    expect(reorderPageImageLayers(images, "banner", "bring-to-front")).toBe(images);
    expect(reorderPageImageLayers(images, "back", "send-to-back")).toBe(images);
    expect(getPageImageLayerIndex(images, "missing")).toBe(-1);
  });
});

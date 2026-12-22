import { describe, expect, it } from "vitest";
import type { NotePageImage } from "@kos/domain";
import { alignPageImages, expandPageImageSelection, getPageImageLayerIndex, getPageImageLayerPosition, normalizePageImageGroups, reorderPageImageLayers, setPageImageGroup } from "./page-image-layers";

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

  it("expands a selection to every member of a selected group", () => {
    const images = [
      { ...image("one"), groupId: "group-a" },
      image("independent"),
      { ...image("two"), groupId: "group-a" },
      { ...image("three"), groupId: "group-b" },
    ];
    expect(expandPageImageSelection(images, ["one"])).toEqual(["one", "two"]);
    expect(expandPageImageSelection(images, ["independent", "three"])).toEqual(["independent", "three"]);
  });


  it("keeps banners outside groups even when loading legacy group metadata", () => {
    const images = [
      { ...image("one"), groupId: "group-a" },
      { ...image("two"), groupId: "group-a" },
      { ...image("banner", { layout: "horizontal" }), groupId: "group-a" },
    ];
    expect(expandPageImageSelection(images, ["banner"])).toEqual(["banner"]);
    const normalized = normalizePageImageGroups(images);
    expect(normalized[0]?.groupId).toBe("group-a");
    expect(normalized[1]?.groupId).toBe("group-a");
    expect(normalized[2]?.groupId).toBeUndefined();
  });

  it("reports layer positions by group unit rather than individual image index", () => {
    const images = [
      image("back"),
      { ...image("group-one"), groupId: "group-a" },
      image("middle"),
      { ...image("group-two"), groupId: "group-a", locked: true },
      image("front"),
    ];
    expect(getPageImageLayerPosition(images, "group-one")).toEqual({
      index: 1,
      count: 4,
      locked: true,
    });
    expect(getPageImageLayerPosition(images, "middle")).toEqual({
      index: 2,
      count: 4,
      locked: false,
    });
    expect(getPageImageLayerPosition(images, "missing")).toBeNull();
    expect(getPageImageLayerPosition(images, "banner")).toBeNull();
  });

  it("moves a group as one layer-stack unit and preserves its internal order", () => {
    const images = [
      image("back"),
      { ...image("group-one"), groupId: "group-a" },
      image("middle"),
      { ...image("group-two"), groupId: "group-a" },
      image("front"),
    ];
    const reordered = reorderPageImageLayers(images, "group-one", "bring-to-front");
    expect(reordered.map((item) => item.id)).toEqual([
      "back", "middle", "front", "group-one", "group-two",
    ]);
    const grouped = reordered.filter((item) => item.groupId === "group-a");
    expect(grouped.map((item) => item.id)).toEqual(["group-one", "group-two"]);
  });

  it("aligns a selected group as one object without changing member offsets", () => {
    const images = [
      { ...image("group-one"), x: 10, y: 30, groupId: "group-a" },
      { ...image("group-two"), x: 120, y: 90, groupId: "group-a" },
      { ...image("independent"), x: 300, y: 0 },
    ];
    const aligned = alignPageImages(images, ["group-one", "independent"], "right");
    expect(aligned[0]?.x).toBe(190);
    expect(aligned[1]?.x).toBe(300);
    expect(aligned[1]!.x - aligned[0]!.x).toBe(110);
    expect(aligned[2]?.x).toBe(300);
  });

  it("removes orphaned group IDs when a member is removed or becomes a banner", () => {
    const images = [
      { ...image("one"), groupId: "group-a" },
      { ...image("two"), groupId: "group-a" },
      { ...image("three"), groupId: "group-b" },
      { ...image("banner", { layout: "horizontal" }), groupId: "group-b" },
    ];
    const normalized = normalizePageImageGroups(images);
    expect(normalized[0]?.groupId).toBe("group-a");
    expect(normalized[1]?.groupId).toBe("group-a");
    expect(normalized[2]?.groupId).toBeUndefined();
    expect(normalized[3]?.groupId).toBeUndefined();
  });

  it("does not partially align a group containing a locked member", () => {
    const images = [
      { ...image("group-one"), x: 10, groupId: "group-a" },
      { ...image("group-two"), x: 120, groupId: "group-a", locked: true },
      { ...image("independent-one"), x: 300 },
      { ...image("independent-two"), x: 500 },
    ];
    const aligned = alignPageImages(images, ["group-one", "independent-one", "independent-two"], "left");
    expect(aligned[0]).toBe(images[0]);
    expect(aligned[1]).toBe(images[1]);
    expect(aligned[2]?.x).toBe(300);
    expect(aligned[3]?.x).toBe(300);
  });

  it("does not partially reorder a group containing a locked member", () => {
    const images = [
      { ...image("group-one"), groupId: "group-a" },
      { ...image("group-two"), groupId: "group-a", locked: true },
      image("front"),
    ];
    expect(reorderPageImageLayers(images, "group-one", "bring-to-front")).toBe(images);
  });

});

describe("page image layer organization", () => {
  it("does not reorder a locked image", () => {
    const images = [{ ...image("locked"), locked: true }, image("front")];
    expect(reorderPageImageLayers(images, "locked", "bring-to-front")).toBe(images);
  });

  it("keeps grouped free images contiguous without moving banner slots", () => {
    const banner = image("banner", { layout: "horizontal" });
    const images = [image("one"), banner, image("middle"), image("two"), image("front")];
    const grouped = setPageImageGroup(images, ["one", "two"], "group-1");
    expect(grouped.map((item) => item.id)).toEqual(["one", "banner", "two", "middle", "front"]);
    expect(grouped[0]?.groupId).toBe("group-1");
    expect(grouped[2]?.groupId).toBe("group-1");
    expect(grouped[1]).toBe(banner);
  });

  it("groups only movable free images and can ungroup them", () => {
    const images = [image("one"), image("two"), image("banner", { layout: "horizontal" })];
    const grouped = setPageImageGroup(images, ["one", "two"], "group-1");
    expect(grouped.slice(0, 2).map((item) => item.groupId)).toEqual(["group-1", "group-1"]);
    expect(grouped[2]).toBe(images[2]);
    const ungrouped = setPageImageGroup(grouped, ["one", "two"]);
    expect(ungrouped.slice(0, 2).every((item) => item.groupId === undefined)).toBe(true);
  });

  it("aligns multiple images without moving locked items or banners", () => {
    const images = [
      { ...image("one"), x: 10, y: 20 },
      { ...image("two"), x: 120, y: 80 },
      { ...image("locked"), x: 250, y: 30, locked: true },
      image("banner", { layout: "horizontal" }),
    ];
    const aligned = alignPageImages(images, ["one", "two", "locked", "banner"], "left");
    expect(aligned[0]?.x).toBe(10);
    expect(aligned[1]?.x).toBe(10);
    expect(aligned[2]).toBe(images[2]);
    expect(aligned[3]).toBe(images[3]);
  });
});

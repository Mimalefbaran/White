import { describe, expect, it } from "vitest";
import { getPageImageSnapZone, snapPageImageToZone } from "./page-image-snap";
import type { NotePageImage } from "@kos/domain";

const bounds = { left: 100, top: 50, width: 1200, height: 800 };

const image: NotePageImage = {
  id: "image-1",
  src: "data:image/png;base64,AA==",
  alt: "Test image",
  x: 320,
  y: 180,
  width: 480,
  height: 270,
  crop: { x: 38, y: 62, zoom: 1.4 },
};

describe("getPageImageSnapZone", () => {
  it("recognizes the left and right vertical targets", () => {
    expect(getPageImageSnapZone(120, 420, bounds)).toBe("vertical-left");
    expect(getPageImageSnapZone(1280, 420, bounds)).toBe("vertical-right");
  });

  it("recognizes the centered horizontal target along the top edge", () => {
    expect(getPageImageSnapZone(700, 60, bounds)).toBe("horizontal");
  });

  it("does not snap while the pointer is in the normal canvas area", () => {
    expect(getPageImageSnapZone(700, 420, bounds)).toBeNull();
    expect(getPageImageSnapZone(700, 840, bounds)).toBeNull();
    expect(getPageImageSnapZone(40, 420, bounds)).toBeNull();
  });
});

describe("snapPageImageToZone", () => {
  it("creates a full-width horizontal banner and preserves crop", () => {
    const snapped = snapPageImageToZone(image, "horizontal", 1200, 800);
    expect(snapped).toMatchObject({
      x: 0, y: 0, width: 1200, height: 250,
      crop: image.crop,
      banner: { layout: "horizontal" },
    });
  });

  it("creates matching vertical banners on either side", () => {
    const left = snapPageImageToZone(image, "vertical-left", 1200, 800);
    const right = snapPageImageToZone(image, "vertical-right", 1200, 800);

    expect(left).toMatchObject({
      x: 0, y: 0, width: 233, height: 800,
      banner: { layout: "vertical", side: "left" },
    });
    expect(right).toMatchObject({
      x: 967, y: 0, width: 233, height: 800,
      banner: { layout: "vertical", side: "right" },
    });
    expect(left.crop).toEqual(image.crop);
    expect(right.crop).toEqual(image.crop);
  });

  it("uses the legacy responsive vertical width at tablet viewport sizes", () => {
    const banner = snapPageImageToZone(image, "vertical-right", 1200, 700, 800);
    expect(banner).toMatchObject({
      x: 1024, width: 176, height: 700,
      banner: { layout: "vertical", side: "right" },
    });
  });
});

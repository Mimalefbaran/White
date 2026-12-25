import { describe, expect, it } from "vitest";
import type { NotePageImage } from "@kos/domain";
import { calculatePageImageTextWraps, type PageFlowRect } from "./page-image-text-flow";

const page: PageFlowRect = { left: 100, top: 50, width: 1000, height: 900 };
const text: PageFlowRect = { left: 300, top: 250, width: 640, height: 120 };

function image(overrides: Partial<NotePageImage> = {}): NotePageImage {
  return {
    id: "image-1",
    src: "data:image/webp;base64,AAAA",
    alt: "Editorial photo",
    x: 160,
    y: 230,
    width: 180,
    height: 260,
    ...overrides,
  };
}

describe("calculatePageImageTextWraps", () => {
  it("wraps the first line beside a left-side image", () => {
    const [wrap] = calculatePageImageTextWraps([image()], page, text);

    expect(wrap).toEqual({
      id: "page-image-text-wrap:left",
      side: "left",
      width: 162,
      height: 312,
      shapeOutside: "path('M 0 8 H 162 V 312 H 0 Z')",
    });
  });

  it("wraps a right-side image only from its own vertical position", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ x: 620, y: 420, height: 180 })],
      page,
      text,
    );

    expect(wrap).toEqual({
      id: "page-image-text-wrap:right",
      side: "right",
      width: 242,
      height: 422,
      shapeOutside: "path('M 0 198 H 224 V 422 H 0 Z')",
    });
  });

  it("combines two left-side images into one float and preserves the clear gap between them", () => {
    const wraps = calculatePageImageTextWraps(
      [
        image({ id: "first" }),
        image({ id: "second", x: 200, y: 600, height: 120 }),
      ],
      page,
      text,
    );

    expect(wraps).toEqual([{
      id: "page-image-text-wrap:left",
      side: "left",
      width: 202,
      height: 542,
      shapeOutside: "path('M 0 8 H 162 V 312 H 0 Z M 0 378 H 202 V 542 H 0 Z')",
    }]);
  });

  it("combines multiple overlapping images on one side without stacking float boxes", () => {
    const wraps = calculatePageImageTextWraps(
      [
        image({ id: "first" }),
        image({ id: "second", x: 200, y: 300, height: 300 }),
        image({ id: "third", x: 180, y: 420, height: 180 }),
      ],
      page,
      text,
    );

    expect(wraps).toHaveLength(1);
    expect(wraps[0]?.side).toBe("left");
    expect(wraps[0]?.shapeOutside).toContain("path(");
    expect(wraps[0]?.shapeOutside.match(/M /g)).toHaveLength(3);
    expect(wraps[0]?.height).toBe(542);
  });

  it("uses a full-width break when a float would leave a narrow text lane", () => {
    const wraps = calculatePageImageTextWraps(
      [image()],
      page,
      { ...text, width: 500 },
    );

    expect(wraps).toEqual([
      {
        id: "page-image-text-wrap:left",
        side: "left",
        width: 250,
        height: 312,
        shapeOutside: "path('M 0 8 H 250 V 312 H 0 Z')",
      },
      {
        id: "page-image-text-wrap:right",
        side: "right",
        width: 250,
        height: 312,
        shapeOutside: "path('M 0 8 H 250 V 312 H 0 Z')",
      },
    ]);
  });

  it("preserves the image's horizontal offset inside the text column", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ x: 220 })],
      page,
      text,
    );

    expect(wrap?.side).toBe("left");
    expect(wrap?.width).toBe(222);
    expect(wrap?.shapeOutside).toBe("path('M 0 8 H 222 V 312 H 0 Z')");
  });

  it("ignores images that do not intersect the text column", () => {
    const result = calculatePageImageTextWraps(
      [image({ x: -300, width: 150 })],
      page,
      text,
    );

    expect(result).toEqual([]);
  });

  it("uses two coordinated floats for a near-full-width image break", () => {
    const wraps = calculatePageImageTextWraps(
      [image({ x: 330, y: 100, width: 380, height: 300 })],
      page,
      text,
    );

    expect(wraps).toHaveLength(2);
    expect(wraps.map((wrap) => [wrap.side, wrap.width, wrap.height])).toEqual([
      ["left", 320, 222],
      ["right", 320, 222],
    ]);
    expect(wraps.every((wrap) =>
      wrap.shapeOutside === "path('M 0 0 H 320 V 222 H 0 Z')",
    )).toBe(true);
  });

  it("keeps a centred image on a full-width break while it moves a few pixels", () => {
    const wraps = [410, 430, 450].map((x) =>
      calculatePageImageTextWraps(
        [image({ x, width: 180 })],
        page,
        text,
      ),
    );

    expect(new Set(wraps.map((items) => JSON.stringify(items))).size).toBe(1);
    expect(wraps[0]).toEqual([
      {
        id: "page-image-text-wrap:left",
        side: "left",
        width: 320,
        height: 312,
        shapeOutside: "path('M 0 8 H 320 V 312 H 0 Z')",
      },
      {
        id: "page-image-text-wrap:right",
        side: "right",
        width: 320,
        height: 312,
        shapeOutside: "path('M 0 8 H 320 V 312 H 0 Z')",
      },
    ]);
  });

  it("extends the text exclusion through the caption below a floating image", () => {
    const [singleLine] = calculatePageImageTextWraps(
      [image({ caption: "A short caption" })],
      page,
      text,
    );
    const [multipleLines] = calculatePageImageTextWraps(
      [image({ caption: "x".repeat(65) })],
      page,
      text,
    );

    expect(singleLine?.height).toBe(339);
    expect(singleLine?.shapeOutside).toBe(
      "path('M 0 8 H 162 V 339 H 0 Z')",
    );
    expect(multipleLines?.height).toBe(377);
  });

  it("does not reserve caption space when no caption is set", () => {
    const [wrap] = calculatePageImageTextWraps([image()], page, text);
    expect(wrap?.height).toBe(312);
  });

  it("coordinates both sides for an image crossing the column centre", () => {
    const wraps = calculatePageImageTextWraps(
      [
        image({ id: "left", height: 120 }),
        image({ id: "centre", x: 400, height: 420 }),
      ],
      page,
      text,
    );

    expect(wraps).toHaveLength(2);
    expect(wraps.every((wrap) => wrap.height === 472)).toBe(true);
    expect(wraps[0]?.shapeOutside).toContain("M 0 8 H 320 V 472 H 0 Z");
    expect(wraps[1]?.shapeOutside).toBe("path('M 0 8 H 320 V 472 H 0 Z')");
  });

  it("keeps the full vertical offset for images below the current text", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ y: 700 })],
      page,
      { ...text, height: 20 },
    );

    expect(wrap?.height).toBe(782);
    expect(wrap?.shapeOutside).toBe(
      "path('M 0 478 H 162 V 782 H 0 Z')",
    );
  });

  it("clips the upper gap when an image begins above the text root", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ y: 120, height: 220 })],
      page,
      text,
    );

    expect(wrap?.width).toBe(162);
    expect(wrap?.height).toBe(162);
    expect(wrap?.shapeOutside).toBe(
      "path('M 0 0 H 162 V 162 H 0 Z')",
    );
  });
});

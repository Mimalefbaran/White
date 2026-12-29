import { describe, expect, it } from "vitest";
import type { NotePageImage } from "@kos/domain";
import { calculatePageImageTextWraps as calculate, type PageFlowRect } from "./page-image-text-flow";

/** These geometry cases pin their own gap, independent of the product spacing. */
const calculatePageImageTextWraps = (
  images: Parameters<typeof calculate>[0], page: Parameters<typeof calculate>[1], text: Parameters<typeof calculate>[2],
) => calculate(images, page, text, 22);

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
      top: 8,
      width: 162,
      height: 304,
      shapeOutside: "polygon(evenodd, 0px 0px, 162px 0px, 162px 304px, 0px 304px)",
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
      top: 198,
      width: 242,
      height: 224,
      shapeOutside: "polygon(evenodd, 0px 0px, 224px 0px, 224px 224px, 0px 224px)",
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
      top: 8,
      width: 202,
      height: 534,
      shapeOutside: "polygon(evenodd, 0px 0px, 162px 0px, 162px 304px, 0px 304px, 0px 370px, 202px 370px, 202px 534px, 0px 534px, 0px 370px, 0px 304px)",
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
    expect(wraps[0]?.shapeOutside).toContain("polygon(");
    expect(wraps[0]?.shapeOutside.split("px").length).toBeGreaterThan(8);
    expect(wraps[0]?.top).toBe(8);
    expect(wraps[0]?.height).toBe(414);
  });

  it("uses a full-width break when a float would leave a narrow text lane", () => {
    const wraps = calculatePageImageTextWraps(
      [image()],
      page,
      { ...text, width: 500 },
    );

    expect(wraps).toHaveLength(2);
    expect(wraps[0]?.width).toBe(250);
    expect(wraps[0]?.top).toBe(8);
    expect(wraps[0]?.shapeOutside).toContain("polygon(evenodd, 0px 0px, 250px 0px");
    expect(wraps[1]).toEqual({
      id: "page-image-text-wrap:right",
      side: "right",
      top: 8,
      width: 250,
      height: 304,
      shapeOutside: "polygon(evenodd, 0px 0px, 250px 0px, 250px 304px, 0px 304px)",
    });
  });

  it("preserves the image's horizontal offset inside the text column", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ x: 220 })],
      page,
      text,
    );

    expect(wrap?.side).toBe("left");
    expect(wrap?.top).toBe(8);
    expect(wrap?.width).toBe(222);
    expect(wrap?.height).toBe(304);
    expect(wrap?.shapeOutside).toBe("polygon(evenodd, 0px 0px, 222px 0px, 222px 304px, 0px 304px)");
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
    expect(wraps.map((wrap) => [wrap.side, wrap.top, wrap.width, wrap.height])).toEqual([
      ["left", 0, 320, 222],
      ["right", 0, 320, 222],
    ]);
    expect(wraps.every((wrap) =>
      wrap.shapeOutside === "polygon(evenodd, 0px 0px, 320px 0px, 320px 222px, 0px 222px)",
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
        top: 8,
        width: 320,
        height: 304,
        shapeOutside: "polygon(evenodd, 0px 0px, 320px 0px, 320px 304px, 0px 304px)",
      },
      {
        id: "page-image-text-wrap:right",
        side: "right",
        top: 8,
        width: 320,
        height: 304,
        shapeOutside: "polygon(evenodd, 0px 0px, 320px 0px, 320px 304px, 0px 304px)",
      },
    ]);
  });

  it("uses one continuous polygon for two vertically separated centred images", () => {
    const wraps = calculatePageImageTextWraps(
      [
        image({ id: "first-centred", x: 430, y: 230, width: 180, height: 260 }),
        image({ id: "second-centred", x: 430, y: 700, width: 180, height: 180 }),
      ],
      page,
      text,
    );

    expect(wraps).toHaveLength(2);
    expect(wraps.map((wrap) => wrap.side)).toEqual(["left", "right"]);
    for (const wrap of wraps) {
      expect(wrap.shapeOutside).toMatch(/^polygon\(evenodd,/);
      expect(wrap.top).toBe(8);
      expect(wrap.shapeOutside).toContain("0px 304px");
      expect(wrap.shapeOutside).toContain("0px 470px");
      expect(wrap.shapeOutside).not.toContain("path(");
    }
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

    expect(singleLine?.top).toBe(8);
    expect(singleLine?.height).toBe(331);
    expect(singleLine?.shapeOutside).toBe(
      "polygon(evenodd, 0px 0px, 162px 0px, 162px 331px, 0px 331px)",
    );
    expect(multipleLines?.height).toBe(369);
  });

  it("does not reserve caption space when no caption is set", () => {
    const [wrap] = calculatePageImageTextWraps([image()], page, text);
    expect(wrap?.top).toBe(8);
    expect(wrap?.height).toBe(304);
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
    expect(wraps.every((wrap) => wrap.top === 8 && wrap.height === 464)).toBe(true);
    expect(wraps[0]?.shapeOutside).toContain("polygon(evenodd, 0px 0px, 320px 0px");
    expect(wraps[1]?.shapeOutside).toBe("polygon(evenodd, 0px 0px, 320px 0px, 320px 464px, 0px 464px)");
  });

  it("keeps the full vertical offset for images below the current text", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ y: 700 })],
      page,
      { ...text, height: 20 },
    );

    expect(wrap?.top).toBe(478);
    expect(wrap?.height).toBe(304);
    expect(wrap?.shapeOutside).toBe(
      "polygon(evenodd, 0px 0px, 162px 0px, 162px 304px, 0px 304px)",
    );
  });

  it("clips the upper gap when an image begins above the text root", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ y: 120, height: 220 })],
      page,
      text,
    );

    expect(wrap?.top).toBe(0);
    expect(wrap?.width).toBe(162);
    expect(wrap?.height).toBe(162);
    expect(wrap?.shapeOutside).toBe(
      "polygon(evenodd, 0px 0px, 162px 0px, 162px 162px, 0px 162px)",
    );
  });
});

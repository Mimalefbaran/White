import { describe, expect, it } from "vitest";
import type { NotePageImage } from "@kos/domain";
import { calculatePageImageTextWraps, type PageFlowRect } from "./page-image-text-flow";

const page: PageFlowRect = { left: 100, top: 50, width: 1000, height: 900 };
const text: PageFlowRect = { left: 300, top: 250, width: 400, height: 120 };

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
      id: "image-1",
      side: "left",
      width: 158,
      height: 308,
      shapeOutside: "polygon(0px 12px, 158px 12px, 158px 308px, 0px 308px)",
    });
  });

  it("wraps a right-side image only from its own vertical position", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ x: 500, y: 420, height: 180 })],
      page,
      text,
    );

    expect(wrap).toEqual({
      id: "image-1",
      side: "right",
      width: 118,
      height: 418,
      shapeOutside: "polygon(0px 202px, 118px 202px, 118px 418px, 0px 418px)",
    });
  });

  it("preserves the image's horizontal offset inside the text column", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ x: 220 })],
      page,
      text,
    );

    expect(wrap?.side).toBe("left");
    expect(wrap?.width).toBe(218);
    expect(wrap?.shapeOutside).toBe(
      "polygon(2px 12px, 218px 12px, 218px 308px, 2px 308px)",
    );
  });

  it("ignores images that do not intersect the text column", () => {
    const result = calculatePageImageTextWraps(
      [image({ x: -300, width: 150 })],
      page,
      text,
    );

    expect(result).toEqual([]);
  });

  it("uses a full-width text break for near-full-width images", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ x: 200, y: 100, width: 380, height: 300 })],
      page,
      text,
    );

    expect(wrap).toEqual({
      id: "image-1",
      side: "left",
      width: 400,
      height: 218,
      shapeOutside: "polygon(0px 0px, 400px 0px, 400px 218px, 0px 218px)",
    });
  });

  it("keeps a centred image on a full-width break while it moves a few pixels", () => {
    const wraps = [280, 300, 320].map((x) =>
      calculatePageImageTextWraps(
        [image({ x, width: 180 })],
        page,
        text,
      ),
    );

    expect(new Set(wraps.map((items) => JSON.stringify(items))).size).toBe(1);
    expect(wraps[0]).toEqual([{
      id: "image-1",
      side: "left",
      width: 400,
      height: 308,
      shapeOutside: "polygon(0px 12px, 400px 12px, 400px 308px, 0px 308px)",
    }]);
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

    expect(singleLine?.height).toBe(332);
    expect(singleLine?.shapeOutside).toBe(
      "polygon(0px 12px, 158px 12px, 158px 332px, 0px 332px)",
    );
    expect(multipleLines?.height).toBe(364);
  });

  it("does not reserve caption space when no caption is set", () => {
    const [wrap] = calculatePageImageTextWraps([image()], page, text);
    expect(wrap?.height).toBe(308);
  });

  it("tracks different image heights without altering their top offsets", () => {
    const [shortWrap, tallWrap] = calculatePageImageTextWraps(
      [
        image({ id: "short", height: 120 }),
        image({ id: "tall", x: 400, height: 420 }),
      ],
      page,
      text,
    );

    expect(shortWrap?.height).toBe(168);
    expect(shortWrap?.shapeOutside).toContain("12px");
    expect(tallWrap?.height).toBe(468);
    expect(tallWrap?.shapeOutside).toContain("12px");
  });

  it("keeps the full vertical offset for images below the current text", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ y: 700 })],
      page,
      { ...text, height: 20 },
    );

    expect(wrap?.height).toBe(778);
    expect(wrap?.shapeOutside).toBe(
      "polygon(0px 482px, 158px 482px, 158px 778px, 0px 778px)",
    );
  });

  it("clips the upper gap when an image begins above the text root", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ y: 120, height: 220 })],
      page,
      text,
    );

    expect(wrap?.height).toBe(158);
    expect(wrap?.shapeOutside).toBe(
      "polygon(0px 0px, 158px 0px, 158px 158px, 0px 158px)",
    );
  });
});

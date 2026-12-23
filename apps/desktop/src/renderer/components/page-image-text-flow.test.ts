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
      id: "image-1",
      side: "left",
      width: 162,
      height: 312,
      shapeOutside: "polygon(0px 8px, 162px 8px, 162px 312px, 0px 312px)",
    });
  });

  it("wraps a right-side image only from its own vertical position", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ x: 620, y: 420, height: 180 })],
      page,
      text,
    );

    expect(wrap).toEqual({
      id: "image-1",
      side: "right",
      width: 242,
      height: 422,
      shapeOutside: "polygon(0px 198px, 224px 198px, 224px 422px, 0px 422px)",
    });
  });

  it("uses a full-width break when a float would leave a narrow text lane", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image()],
      page,
      { ...text, width: 500 },
    );

    expect(wrap).toEqual({
      id: "image-1",
      side: "left",
      width: 500,
      height: 312,
      shapeOutside: "polygon(0px 8px, 500px 8px, 500px 312px, 0px 312px)",
    });
  });

  it("preserves the image's horizontal offset inside the text column", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ x: 220 })],
      page,
      text,
    );

    expect(wrap?.side).toBe("left");
    expect(wrap?.width).toBe(222);
    expect(wrap?.shapeOutside).toBe(
      "polygon(0px 8px, 222px 8px, 222px 312px, 0px 312px)",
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
      [image({ x: 330, y: 100, width: 380, height: 300 })],
      page,
      text,
    );

    expect(wrap).toEqual({
      id: "image-1",
      side: "left",
      width: 640,
      height: 222,
      shapeOutside: "polygon(0px 0px, 640px 0px, 640px 222px, 0px 222px)",
    });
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
    expect(wraps[0]).toEqual([{
      id: "image-1",
      side: "left",
      width: 640,
      height: 312,
      shapeOutside: "polygon(0px 8px, 640px 8px, 640px 312px, 0px 312px)",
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

    expect(singleLine?.height).toBe(339);
    expect(singleLine?.shapeOutside).toBe(
      "polygon(0px 8px, 162px 8px, 162px 339px, 0px 339px)",
    );
    expect(multipleLines?.height).toBe(377);
  });

  it("does not reserve caption space when no caption is set", () => {
    const [wrap] = calculatePageImageTextWraps([image()], page, text);
    expect(wrap?.height).toBe(312);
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

    expect(shortWrap?.height).toBe(172);
    expect(shortWrap?.shapeOutside).toContain("8px");
    expect(tallWrap?.height).toBe(472);
    expect(tallWrap?.shapeOutside).toContain("8px");
  });

  it("keeps the full vertical offset for images below the current text", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ y: 700 })],
      page,
      { ...text, height: 20 },
    );

    expect(wrap?.height).toBe(782);
    expect(wrap?.shapeOutside).toBe(
      "polygon(0px 478px, 162px 478px, 162px 782px, 0px 782px)",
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
      "polygon(0px 0px, 162px 0px, 162px 162px, 0px 162px)",
    );
  });
});

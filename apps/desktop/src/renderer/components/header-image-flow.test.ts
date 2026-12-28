import { describe, expect, it } from "vitest";
import type { NotePageImage } from "@kos/domain";
import { calculateHeaderFlowLayout as calculate, type HeaderFlowRect } from "./header-image-flow";

/** These geometry cases pin their own gap, independent of the product spacing. */
const calculateHeaderFlowLayout = (
  images: Parameters<typeof calculate>[0], page: Parameters<typeof calculate>[1], container: Parameters<typeof calculate>[2],
) => calculate(images, page, container, 18);

const page = { left: 100, top: 50 };
const header: HeaderFlowRect = { left: 300, top: 200, width: 760, height: 190 };

function image(overrides: Partial<NotePageImage> = {}): NotePageImage {
  return {
    id: "image-1",
    src: "data:image/webp;base64,AAAA",
    alt: "Editorial photo",
    x: 160,
    y: 100,
    width: 300,
    height: 500,
    ...overrides,
  };
}

describe("calculateHeaderFlowLayout", () => {
  it("keeps the header in its natural full-width lane when images are below it", () => {
    expect(calculateHeaderFlowLayout(
      [image({ y: 500 })],
      page,
      header,
    )).toEqual({
      left: 0,
      width: 760,
      topOffset: 0,
      titleFontSize: 48,
    });
  });

  it("moves the header to the right when an image occupies its left side", () => {
    expect(calculateHeaderFlowLayout(
      [image({ x: 0, y: 100, width: 300, height: 260 })],
      page,
      header,
    )).toEqual({
      left: 118,
      width: 642,
      topOffset: 0,
      titleFontSize: 48,
    });
  });

  it("uses the left lane when an image occupies the right side", () => {
    const layout = calculateHeaderFlowLayout(
      [image({ x: 600, y: 100, width: 300, height: 260 })],
      page,
      header,
    );

    expect(layout.left).toBe(0);
    expect(layout.width).toBe(382);
    expect(layout.topOffset).toBe(0);
    expect(layout.titleFontSize).toBe(48);
  });

  it("keeps the header at least half the article width beside an image", () => {
    const layout = calculateHeaderFlowLayout(
      [image({ x: 570, y: 100, width: 350, height: 260 })],
      page,
      header,
    );

    // The remaining side lane is 352px (less than half of 760px), so the
    // heading must move below the image rather than becoming too narrow.
    expect(layout.left).toBe(0);
    expect(layout.width).toBe(760);
    expect(layout.topOffset).toBe(228);
    expect(layout.titleFontSize).toBe(48);
  });

  it("keeps the header below a centred image during small horizontal movements", () => {
    const layouts = [418, 430, 442].map((x) =>
      calculateHeaderFlowLayout(
        [image({ x, y: 100, width: 300, height: 260 })],
        page,
        header,
      ),
    );

    expect(new Set(layouts.map((layout) => JSON.stringify(layout))).size).toBe(1);
    expect(layouts[0]).toEqual({
      left: 0,
      width: 760,
      topOffset: 228,
      titleFontSize: 48,
    });
  });

  it("moves the header below images when both sides are blocked", () => {
    const layout = calculateHeaderFlowLayout(
      [
        image({ id: "left", x: -100, y: 100, width: 400, height: 260 }),
        image({ id: "right", x: 550, y: 130, width: 260, height: 300 }),
      ],
      page,
      header,
    );

    expect(layout.left).toBe(0);
    expect(layout.width).toBe(760);
    expect(layout.topOffset).toBe(298);
    expect(layout.titleFontSize).toBe(48);
  });

  it("does not shrink the header for an image that does not overlap horizontally", () => {
    expect(calculateHeaderFlowLayout(
      [image({ x: -500, y: 100, width: 300 })],
      page,
      header,
    ).width).toBe(760);
  });
});

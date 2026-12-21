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
  it("positions the first text line beside a left-side image and preserves its exact height", () => {
    const [wrap] = calculatePageImageTextWraps([image()], page, text);

    expect(wrap).toEqual({
      id: "image-1",
      side: "left",
      width: 158,
      height: 296,
      marginTop: 12,
      shapeOutside: "inset(0px 0px 0px 0px)",
    });
  });

  it("wraps a right-aligned image from the opposite edge", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ x: 500 })],
      page,
      text,
    );

    expect(wrap?.side).toBe("right");
    expect(wrap?.width).toBe(118);
    expect(wrap?.height).toBe(296);
    expect(wrap?.marginTop).toBe(12);
    expect(wrap?.shapeOutside).toBe("inset(0px 0px 0px 0px)");
  });

  it("keeps an image's actual horizontal position inside the wider text column", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ x: 220 })],
      page,
      text,
    );

    expect(wrap?.side).toBe("left");
    expect(wrap?.width).toBe(218);
    expect(wrap?.shapeOutside).toBe("inset(0px 0px 0px 2px)");
  });

  it("ignores images that do not intersect the text column", () => {
    const result = calculatePageImageTextWraps(
      [image({ x: -300, width: 150 })],
      page,
      text,
    );

    expect(result).toEqual([]);
  });

  it("uses a full-width text break when an image leaves too little reading space", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ x: 200, y: 100, width: 380, height: 300 })],
      page,
      text,
    );

    expect(wrap?.side).toBe("left");
    expect(wrap?.width).toBe(400);
    expect(wrap?.height).toBe(336);
    expect(wrap?.marginTop).toBe(-118);
    expect(wrap?.shapeOutside).toBe("inset(0px)");
  });

  it("makes the vertical exclusion track the image dimensions", () => {
    const [shortWrap, tallWrap] = calculatePageImageTextWraps(
      [
        image({ id: "short", height: 120 }),
        image({ id: "tall", x: 700, height: 420 }),
      ],
      page,
      text,
    );

    expect(shortWrap?.height).toBe(156);
    expect(tallWrap?.height).toBe(456);
  });

  it("keeps exclusions for images below the current text height", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ y: 700 })],
      page,
      { ...text, height: 20 },
    );

    expect(wrap?.id).toBe("image-1");
    expect(wrap?.marginTop).toBe(482);
  });

  it("can wrap around images that begin above the editor but extend into it", () => {
    const [wrap] = calculatePageImageTextWraps(
      [image({ y: 120, height: 220 })],
      page,
      text,
    );

    expect(wrap?.marginTop).toBe(-98);
    expect(wrap?.height).toBe(256);
  });
});

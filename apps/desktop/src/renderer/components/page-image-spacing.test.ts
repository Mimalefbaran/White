import { describe, expect, it } from "vitest";
import type { NotePageImage } from "@kos/domain";
import { calculateHeaderFlowLayout } from "./header-image-flow";
import { PAGE_IMAGE_GAP, PAGE_IMAGE_SPACE } from "./page-image-spacing";
import { calculatePageImageTextWraps } from "./page-image-text-flow";

const page = { left: 0, top: 0, width: 1400, height: 900 };
const column = { left: 400, top: 0, width: 720, height: 200 };
const image = (width: number, height: number, x = 120): NotePageImage => ({
  id: "a", src: "data:image/webp;base64,AAAA", alt: "", x, y: 0, width, height,
});

describe("standard page image spacing", () => {
  // 491px and 492px sit on either side of the removed 1.2 portrait threshold.
  it.each([[410, 491], [410, 492], [180, 140], [480, 480]])(
    "keeps title and body the same distance from a %ix%i image",
    (width, height) => {
      const img = image(width, height, 530 - width);
      const [wrap] = calculatePageImageTextWraps([img], page, column);
      const header = calculateHeaderFlowLayout([img], page, column);
      const expected = 530 + PAGE_IMAGE_SPACE - column.left;

      expect(wrap?.width).toBe(expected);
      expect(header.left).toBe(expected);
    },
  );

  it("keeps the same space for an image that only touches the column", () => {
    const [wrap] = calculatePageImageTextWraps([image(200, 300, 200)], page, column);
    expect(wrap?.width).toBe(PAGE_IMAGE_SPACE);
  });

  it("counts the empty strip before an inset image when checking the lane", () => {
    const wraps = calculatePageImageTextWraps([image(200, 300, 540)], page, column);
    expect(wraps).toHaveLength(2);
  });

  it("places a displaced header one standard space below the image", () => {
    const centred = image(300, 260, 610);
    const header = calculateHeaderFlowLayout([centred], page, column, PAGE_IMAGE_GAP, 36);
    expect(header.topOffset + 36).toBe(260 + PAGE_IMAGE_SPACE);
  });
});

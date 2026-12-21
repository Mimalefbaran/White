import { describe, expect, it } from "vitest";
import { calculatePageImageBounds } from "./page-image-bounds";

describe("calculatePageImageBounds", () => {
  it("keeps the full frame inside main's horizontal client area and page height", () => {
    expect(calculatePageImageBounds(200, 300, {
      pageLeft: 120,
      pageWidth: 600,
      pageHeight: 900,
      mainLeft: 100,
      mainClientLeft: 1,
      mainClientWidth: 640,
    })).toEqual({
      minX: 0,
      maxX: 400,
      minY: 0,
      maxY: 600,
      rightEdge: 620,
      bottomEdge: 900,
    });
  });

  it("accounts for pages offset by a vertical side banner", () => {
    expect(calculatePageImageBounds(180, 240, {
      pageLeft: 80,
      pageWidth: 620,
      pageHeight: 700,
      mainLeft: 100,
      mainClientLeft: 1,
      mainClientWidth: 640,
    })).toEqual({
      minX: 21,
      maxX: 459,
      minY: 0,
      maxY: 460,
      rightEdge: 560,
      bottomEdge: 700,
    });
  });

  it("pins an oversized image to the available edge instead of allowing it to drift away", () => {
    expect(calculatePageImageBounds(900, 300, {
      pageLeft: 100,
      pageWidth: 600,
      pageHeight: 700,
      mainLeft: 100,
      mainClientLeft: 0,
      mainClientWidth: 600,
    })).toEqual({
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 400,
      rightEdge: 600,
      bottomEdge: 700,
    });
  });

  it("retains the actual edge when an existing image is wider than main", () => {
    const bounds = calculatePageImageBounds(900, 300, {
      pageLeft: 100,
      pageWidth: 900,
      pageHeight: 700,
      mainLeft: 100,
      mainClientLeft: 0,
      mainClientWidth: 600,
    });

    expect(bounds.maxX).toBe(0);
    expect(bounds.rightEdge).toBe(600);
  });
});

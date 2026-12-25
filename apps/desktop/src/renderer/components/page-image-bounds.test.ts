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
      rightEdge: 600,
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
      maxX: 440,
      minY: 0,
      maxY: 460,
      rightEdge: 620,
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


describe("clampPageImageX", () => {
  it("brings an off-screen image into a narrow main column without changing its stored position", async () => {
    const { clampPageImageX } = await import("./page-image-bounds");
    const narrow = calculatePageImageBounds(240, 180, {
      pageLeft: 100,
      pageWidth: 1200,
      pageHeight: 900,
      mainLeft: 100,
      mainClientLeft: 0,
      mainClientWidth: 660,
    });

    expect(clampPageImageX(900, narrow)).toBe(420);
    // The function is render-only; a subsequent wide layout can show the
    // original persisted coordinate again.
    const wide = calculatePageImageBounds(240, 180, {
      pageLeft: 100,
      pageWidth: 1200,
      pageHeight: 900,
      mainLeft: 100,
      mainClientLeft: 0,
      mainClientWidth: 1200,
    });
    expect(clampPageImageX(900, wide)).toBe(900);
  });

  it("respects the visible left offset when a banner occupies a side lane", async () => {
    const { clampPageImageX } = await import("./page-image-bounds");
    const bounds = calculatePageImageBounds(240, 180, {
      pageLeft: 80,
      pageWidth: 1200,
      pageHeight: 900,
      mainLeft: 100,
      mainClientLeft: 0,
      mainClientWidth: 660,
    });

    expect(clampPageImageX(0, bounds)).toBe(20);
    expect(clampPageImageX(900, bounds)).toBe(420);
  });
});

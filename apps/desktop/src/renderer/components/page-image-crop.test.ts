import { describe, expect, it } from "vitest";
import type { NotePageImageCrop } from "@kos/domain";
import { calculateCropImageLayout, calculateCropPanLimits, normalizeImageCrop } from './page-image-crop';

describe("page image crop geometry", () => {
  it("uses the real cover overflow for a landscape source in a square frame", () => {
    const pan = calculateCropPanLimits(480, 480, 1600, 900, 1);
    expect(pan.x).toBeCloseTo(186.6667, 3);
    expect(pan.y).toBe(0);
  });

  it("uses the real cover overflow for a portrait source in a square frame", () => {
    const pan = calculateCropPanLimits(480, 480, 900, 1600, 1);
    expect(pan.x).toBe(0);
    expect(pan.y).toBeCloseTo(186.6667, 3);
  });

  it("supports movement in each axis where a rectangular image has overflow", () => {
    const landscape = calculateCropPanLimits(480, 480, 1600, 900, 1.2);
    const portrait = calculateCropPanLimits(480, 480, 900, 1600, 1.2);
    expect(landscape.x).toBeGreaterThan(0);
    expect(landscape.y).toBeGreaterThan(0);
    expect(portrait.x).toBeGreaterThan(0);
    expect(portrait.y).toBeGreaterThan(0);
  });

  it("normalizes invalid persisted zoom to cover scale", () => {
    expect(normalizeImageCrop({ x: 0, y: 100, zoom: 0.4 })).toEqual({ x: 0, y: 100, zoom: 1 });
  });

  it("lets a landscape source reach both horizontal edges of a square frame", () => {
    const left = calculateCropImageLayout(480, 480, 1600, 900, { x: 0, y: 50, zoom: 1 });
    const right = calculateCropImageLayout(480, 480, 1600, 900, { x: 100, y: 50, zoom: 1 });
    expect(left.left).toBeCloseTo(0, 6);
    expect(right.left + right.width).toBeCloseTo(480, 6);
    expect(left.width).toBeGreaterThan(480);
  });

  it("lets a portrait source reach both vertical edges of a square frame", () => {
    const top = calculateCropImageLayout(480, 480, 900, 1600, { x: 50, y: 0, zoom: 1 });
    const bottom = calculateCropImageLayout(480, 480, 900, 1600, { x: 50, y: 100, zoom: 1 });
    expect(top.top).toBeCloseTo(0, 6);
    expect(bottom.top + bottom.height).toBeCloseTo(480, 6);
  });

  it("keeps all four frame edges covered at crop corners", () => {
    const positions: NotePageImageCrop[] = [
      { x: 0, y: 0, zoom: 1 }, { x: 100, y: 0, zoom: 1 },
      { x: 0, y: 100, zoom: 1 }, { x: 100, y: 100, zoom: 1 },
      { x: 50, y: 50, zoom: 1 }, { x: 0, y: 100, zoom: 0.4 },
    ];
    const dimensions: Array<[number, number]> = [[1600, 900], [900, 1600], [1200, 1200]];
    for (const [naturalWidth, naturalHeight] of dimensions) {
      for (const crop of positions) {
        const layout = calculateCropImageLayout(480, 480, naturalWidth, naturalHeight, crop);
        expect(layout.left).toBeLessThanOrEqual(0.001);
        expect(layout.top).toBeLessThanOrEqual(0.001);
        expect(layout.left + layout.width).toBeGreaterThanOrEqual(479.999);
        expect(layout.top + layout.height).toBeGreaterThanOrEqual(479.999);
      }
    }
  });
});
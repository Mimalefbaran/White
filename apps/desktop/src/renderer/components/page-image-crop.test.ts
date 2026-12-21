import { describe, expect, it } from "vitest";
import type { NotePageImageCrop } from "@kos/domain";
import { calculateCropPanLimits, cropTransform, normalizeImageCrop } from './page-image-crop';

describe("page image crop geometry", () => {
  it("uses the resized frame dimensions to calculate safe pan", () => {
    expect(calculateCropPanLimits(480, 320, 1.2)).toEqual({ x: 48, y: 32 });
    expect(calculateCropPanLimits(480, 700, 1.2)).toEqual({ x: 48, y: 70 });
  });

  it("has no pan room at cover scale or for an invalid zoom-out value", () => {
    expect(calculateCropPanLimits(480, 320, 1)).toEqual({ x: 0, y: 0 });
    expect(calculateCropPanLimits(480, 320, 0.6)).toEqual({ x: 0, y: 0 });
  });

  it("normalizes persisted crop values so an image can never scale below its frame", () => {
    expect(normalizeImageCrop({ x: 0, y: 100, zoom: 0.4 })).toEqual({
      x: 0, y: 100, zoom: 1,
    });
  });

  it("keeps every frame edge covered at all crop positions", () => {
    const positions: NotePageImageCrop[] = [
      { x: 0, y: 0, zoom: 1.2 },
      { x: 100, y: 0, zoom: 1.2 },
      { x: 0, y: 100, zoom: 1.2 },
      { x: 100, y: 100, zoom: 1.2 },
      { x: 50, y: 50, zoom: 1 },
      { x: 0, y: 100, zoom: 0.4 },
    ];

    for (const crop of positions) {
      const normalized = normalizeImageCrop(crop);
      const pan = calculateCropPanLimits(480, 320, normalized.zoom);
      const transform = cropTransform(480, 320, crop);
      const scale = normalized.zoom;
      const offsetX = ((50 - normalized.x) / 50) * pan.x;
      const offsetY = ((50 - normalized.y) / 50) * pan.y;
      const left = (480 - 480 * scale) / 2 + offsetX;
      const top = (320 - 320 * scale) / 2 + offsetY;
      const right = left + 480 * scale;
      const bottom = top + 320 * scale;

      expect(transform).toContain('scale(' + scale + ')');
      expect(left).toBeLessThanOrEqual(0.001);
      expect(top).toBeLessThanOrEqual(0.001);
      expect(right).toBeGreaterThanOrEqual(479.999);
      expect(bottom).toBeGreaterThanOrEqual(319.999);
      expect(Math.abs(offsetX)).toBeLessThanOrEqual(pan.x + 0.001);
      expect(Math.abs(offsetY)).toBeLessThanOrEqual(pan.y + 0.001);
    }
  });
});
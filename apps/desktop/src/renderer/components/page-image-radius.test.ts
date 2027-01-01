import { describe, expect, it } from "vitest";
import {
  getMaxPageImageBorderRadius,
  normalizePageImageBorderRadius,
} from "./page-image-radius.js";

describe("page image corner radius", () => {
  it("uses a small legacy-compatible default for frames without radius metadata", () => {
    expect(normalizePageImageBorderRadius(undefined, 480, 250)).toEqual({
      topLeft: 1,
      topRight: 1,
      bottomRight: 1,
      bottomLeft: 1,
    });
  });

  it("caps each corner at 24 percent of the shorter frame edge", () => {
    expect(getMaxPageImageBorderRadius(480, 250)).toBe(60);
    expect(getMaxPageImageBorderRadius(250, 480)).toBe(60);
    expect(getMaxPageImageBorderRadius(32, 32)).toBe(7);
    expect(getMaxPageImageBorderRadius(8192, 8192)).toBeLessThan(8192 / 2);
  });

  it("normalizes all four corners independently and clamps oversized values", () => {
    expect(normalizePageImageBorderRadius({
      topLeft: 100,
      topRight: 24,
      bottomRight: -8,
      bottomLeft: Number.NaN,
    }, 480, 250)).toEqual({
      topLeft: 60,
      topRight: 24,
      bottomRight: 0,
      bottomLeft: 1,
    });
  });
});

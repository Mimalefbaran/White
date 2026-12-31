import { describe, expect, it } from "vitest";
import {
  DEFAULT_ACCENT_COLOR,
  getAccentColorTokens,
  getContrastRatio,
  normalizeAccentColor,
} from "./accent-color";

describe("accent color preferences", () => {
  it("uses sage green as the default and rejects invalid saved values", () => {
    expect(DEFAULT_ACCENT_COLOR).toBe("#8BC99D");
    expect(normalizeAccentColor(null)).toBe(DEFAULT_ACCENT_COLOR);
    expect(normalizeAccentColor("#abc")).toBe(DEFAULT_ACCENT_COLOR);
    expect(normalizeAccentColor("invalid")).toBe(DEFAULT_ACCENT_COLOR);
    expect(normalizeAccentColor("#7357a5")).toBe("#7357A5");
  });

  it("derives readable button, link and focus colors in both themes", () => {
    for (const accent of ["#8BC99D", "#7357A5", "#142B20", "#FFFFFF", "#F1C40F"]) {
      for (const theme of ["dark", "light"] as const) {
        const tokens = getAccentColorTokens(accent, theme);
        const background = theme === "light" ? "#FFFFFF" : "#030303";
        expect(tokens["--accent"]).toBe(accent);
        expect(getContrastRatio(tokens["--accent-text"]!, tokens["--accent"]!)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(tokens["--note-link"]!, background)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(tokens["--focus-ring"]!, background)).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

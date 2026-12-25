import { describe, expect, it } from "vitest";
import { getPdfPageCaption, extractPdfFigureCaptions } from "./pdf-caption";

describe("PDF figure caption extraction", () => {
  it("extracts English Figure and Fig labels", () => {
    expect(extractPdfFigureCaptions(
      "Introduction\nA paragraph about the chart.\nFigure 1: Annual revenue by region.\nFig. 2 — Customer growth",
    )).toEqual([
      "Annual revenue by region.",
      "Customer growth",
    ]);
  });

  it("extracts Persian figure labels", () => {
    expect(getPdfPageCaption("متن صفحه\nشکل ۱: نمای کلی معماری\nتصویر ۲: نمونه خروجی")).toBe(
      "نمای کلی معماری · نمونه خروجی",
    );
  });

  it("joins a label line with the following caption line", () => {
    expect(getPdfPageCaption("Figure 3\nA comparison of three approaches")).toBe(
      "A comparison of three approaches",
    );
  });

  it("does not turn ordinary prose into a caption", () => {
    expect(getPdfPageCaption("This paragraph describes figure 1 in passing.")).toBeUndefined();
  });

  it("keeps the stored caption within the domain field limit", () => {
    const caption = getPdfPageCaption("Figure 1: " + "A".repeat(900));
    expect(caption).toHaveLength(500);
  });
});

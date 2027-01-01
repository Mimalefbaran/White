import { describe, expect, it } from "vitest";
import { findTextHighlightRanges } from "./search-highlight.js";

describe("search result highlighting", () => {
  it("maps normalized Persian and Arabic letter variants to the source text", () => {
    const text = "مديريت کسب‌وکار";
    expect(findTextHighlightRanges(text, "مدیریت کسبوکار")).toEqual([
      { from: 0, to: text.length },
    ]);
  });

  it("ignores Persian diacritics without losing the original source offsets", () => {
    const text = "مُدیرِیت پروژه";
    expect(findTextHighlightRanges(text, "مدیریت")).toEqual([
      { from: 0, to: "مُدیرِیت".length },
    ]);
  });

  it("falls back to highlighting individual query terms when the phrase is absent", () => {
    const text = "Project planning for a team";
    expect(findTextHighlightRanges(text, "team planning")).toEqual([
      { from: 8, to: 16 },
      { from: 23, to: 27 },
    ]);
  });

  it("supports case-insensitive prefix matches", () => {
    expect(findTextHighlightRanges("Roadmap review", "road")).toEqual([
      { from: 0, to: 4 },
    ]);
  });

  it("returns no ranges for punctuation-only queries", () => {
    expect(findTextHighlightRanges("Some text", " !!! ")).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { normalizeSearchText, normalizeSearchTextSegment } from "./search-normalization.js";

describe("search text normalization", () => {
  it("folds Arabic letter variants, diacritics and Persian half-spaces", () => {
    expect(normalizeSearchText("ياد‌گِيري كِتابخانه")).toBe("یادگیری کتابخانه");
  });

  it("normalizes Persian and Arabic-Indic digits", () => {
    expect(normalizeSearchText("۱۴۰۵ / ١٤٠٦")).toBe("1405 1406");
  });

  it("keeps programming-language symbols while replacing punctuation with spaces", () => {
    expect(normalizeSearchText("C++ & C#")).toBe("c++ c#");
  });

  it("keeps segment whitespace untrimmed for offset mapping", () => {
    expect(normalizeSearchTextSegment("  ياد‌گیری  ")).toBe(" یادگیری ");
  });
});

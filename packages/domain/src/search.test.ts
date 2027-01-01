import { describe, expect, it } from "vitest";
import {
  buildFtsMatchQuery,
  MAX_SEARCH_QUERY_LENGTH,
  extractNoteSearchContent,
  extractPlainText,
  extractSearchKeywords,
  normalizeSearchText,
  tokenizeSearchText,
} from "./search.js";

describe("local search text analysis", () => {
  it("normalizes Persian Arabic letter variants and zero-width joiners", () => {
    expect(normalizeSearchText("مديريت كسب‌وكار")).toBe("مدیریت کسبوکار");
    expect(normalizeSearchText("يادداشت")).toBe("یادداشت");
  });

  it("tokenizes Unicode words and emits a quoted prefix query", () => {
    expect(tokenizeSearchText("مديريت پروژه roadmap")).toEqual(["مدیریت", "پروژه", "roadmap"]);
    expect(buildFtsMatchQuery('مديريت "پروژه"')).toBe('"مدیریت"* AND "پروژه"*');
    expect(buildFtsMatchQuery("!!!")).toBe("");
    const manyTerms = Array.from({ length: 14 }, (_, index) => "token" + index).join(" ");
    expect(buildFtsMatchQuery(manyTerms).split(" AND ")).toHaveLength(14);
    expect(buildFtsMatchQuery("x".repeat(MAX_SEARCH_QUERY_LENGTH + 1))).toBe("");
  });

  it("extracts text from structured editor nodes and visible image descriptions", () => {
    const text = extractPlainText({
      type: "doc",
      content: [
        { type: "heading", content: [{ type: "text", text: "برنامه‌ریزی" }] },
        { type: "paragraph", content: [{ type: "text", text: "مدیریت پروژه" }] },
        { type: "mathExpression", attrs: { latex: "x + y" } },
      ],
    });
    expect(text).toContain("برنامه‌ریزی");
    expect(text).toContain("مدیریت پروژه");
    expect(text).toContain("x + y");

    const content = extractNoteSearchContent({
      schema: 1,
      title: "جلسه",
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "یادداشت" }] }] },
      images: [{
        id: "image-1", src: "blob:" + "a".repeat(64), alt: "نمودار پروژه",
        caption: "نسخهٔ اولیه", x: 0, y: 0, width: 100, height: 100,
      }],
    });
    expect(content).toContain("نمودار پروژه");
    expect(content).toContain("نسخهٔ اولیه");
    expect(content).not.toContain("blob:");
  });

  it("extracts useful keyword candidates and filters common words", () => {
    expect(extractSearchKeywords("مدیریت پروژه", "مدیریت پروژه برای برنامه‌ریزی تیم و زمان‌بندی پروژه"))
      .toEqual(expect.arrayContaining(["مدیریت", "پروژه", "برنامهریزی", "زمانبندی"]));
    expect(extractSearchKeywords("برای و از", "به در را")).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { Schema } from "@tiptap/pm/model";
import { findSearchHighlightRanges, findTextHighlightRanges } from "./search-highlight.js";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    text: { group: "inline" },
  },
  marks: { bold: {} },
});

describe("findSearchHighlightRanges", () => {
  it("matches Persian text across Arabic letter forms, diacritics, half-spaces and marks", () => {
    const originalWord = "ياد‌گِيري";
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [
        schema.text("Before "),
        schema.text("ياد"),
        schema.text("‌گِ", [schema.mark("bold")]),
        schema.text("يري after"),
      ]),
    ]);

    const ranges = findSearchHighlightRanges(doc, "یادگیری");

    expect(ranges).toHaveLength(1);
    expect(doc.textBetween(ranges[0]!.from, ranges[0]!.to, "")).toBe(originalWord);
  });

  it("highlights each distinct search term in reading order", () => {
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [schema.text("فارسی دربارهٔ یادگیری")]),
    ]);

    const ranges = findSearchHighlightRanges(doc, "يادگيري فارسی");

    expect(ranges).toHaveLength(2);
    expect(ranges[0]!.from).toBeLessThan(ranges[1]!.from);
  });

  it("prefers an exact multi-word phrase over separate occurrences of its terms", () => {
    const sample = [
      "sem at tincidunt consequat, neque augue malesuada justo",
      "lectus massa tincidunt nulla, non pellentesque enim lacus vel magna",
      "Donec euismod, nisl eget consectetur sagittis, nisl nunc consequat nisi",
      "Nam tincidunt, magna at interdum consequat",
    ].join(". ");
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [schema.text(sample)]),
    ]);

    const ranges = findSearchHighlightRanges(doc, "tincidunt consequat");
    expect(ranges).toHaveLength(1);
    expect(doc.textBetween(ranges[0]!.from, ranges[0]!.to, "")).toBe("tincidunt consequat");

    const textRanges = findTextHighlightRanges(sample, "tincidunt consequat");
    expect(textRanges.map((range) => sample.slice(range.from, range.to))).toEqual([
      "tincidunt consequat",
    ]);
  });

  it("falls back to query terms, including partial-word matches, when the phrase does not exist", () => {
    const sample = "tincidunt elementum and consequat nisi";
    const ranges = findTextHighlightRanges(sample, "tincidunt consequat");
    expect(ranges.map((range) => sample.slice(range.from, range.to))).toEqual([
      "tincidunt",
      "consequat",
    ]);
  });

  it("highlights partial-word matches such as کتاب inside کتاب‌ها", () => {
    const sample = "کتاب‌ها برای مطالعه";
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [schema.text(sample)]),
    ]);

    const ranges = findSearchHighlightRanges(doc, "کتاب");
    expect(ranges).toHaveLength(1);
    expect(doc.textBetween(ranges[0]!.from, ranges[0]!.to, "")).toBe("کتاب");
  });

  it("keeps words contiguous when bold marks split adjacent text nodes", () => {
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [
        schema.text("کتاب"),
        schema.text("خانه", [schema.mark("bold")]),
      ]),
    ]);

    const ranges = findSearchHighlightRanges(doc, "کتابخانه");
    expect(ranges).toHaveLength(1);
    expect(doc.textBetween(ranges[0]!.from, ranges[0]!.to, "")).toBe("کتابخانه");
  });

  it("normalizes Persian and Arabic-Indic digits and preserves C++/C# symbols", () => {
    const sample = "تاریخ ۱۴۰۵ و C++ و C#";
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [schema.text(sample)]),
    ]);

    expect(findSearchHighlightRanges(doc, "1405")).toHaveLength(1);
    expect(findSearchHighlightRanges(doc, "C++")).toHaveLength(1);
    expect(findSearchHighlightRanges(doc, "C#")).toHaveLength(1);
  });

  it("returns no ranges for punctuation-only queries or notes without a match", () => {
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [schema.text("متن یادداشت")]),
    ]);

    expect(findSearchHighlightRanges(doc, "، ـ")).toEqual([]);
    expect(findSearchHighlightRanges(doc, "یافت نشد")).toEqual([]);
  });
});

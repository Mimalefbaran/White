import { describe, expect, it } from "vitest";
import { Schema } from "@tiptap/pm/model";
import { findSearchHighlightRanges } from "./search-highlight.js";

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

  it("returns no ranges for punctuation-only queries or notes without a match", () => {
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [schema.text("متن یادداشت")]),
    ]);

    expect(findSearchHighlightRanges(doc, "، ـ")).toEqual([]);
    expect(findSearchHighlightRanges(doc, "یافت نشد")).toEqual([]);
  });
});

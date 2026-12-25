import { describe, expect, it } from "vitest";
import { findPdfTextMatches } from "./pdfSearch";

describe("findPdfTextMatches", () => {
  it("finds every occurrence and keeps offsets in the original text", () => {
    const source = "Read the PDF. Then read the PDF again.";
    const matches = findPdfTextMatches(source, "PDF");
    expect(matches.map(({ start, end, text }) => ({ start, end, text }))).toEqual([
      { start: 9, end: 12, text: "PDF" },
      { start: 23, end: 26, text: "PDF" },
    ]);
  });

  it("matches case-insensitively by default and supports case-sensitive search", () => {
    const source = "PDF pdf Pdf";
    expect(findPdfTextMatches(source, "pdf")).toHaveLength(3);
    expect(findPdfTextMatches(source, "pdf", { matchCase: true, wholeWord: false })).toHaveLength(1);
    expect(findPdfTextMatches(source, "PDF", { matchCase: true, wholeWord: false })).toHaveLength(1);
  });

  it("supports whole-word matching for Latin, Persian, and Unicode letters", () => {
    const source = "read reader READ reading. فارسی‌متن فارسی متن";
    expect(findPdfTextMatches(source, "read", { matchCase: false, wholeWord: true }).map((match) => match.text))
      .toEqual(["read", "READ"]);
    expect(findPdfTextMatches(source, "فارسی", { matchCase: false, wholeWord: true }).map((match) => match.text))
      .toEqual(["فارسی", "فارسی"]);
  });

  it("treats runs of whitespace as one phrase separator, including OCR line breaks", () => {
    const source = "The scanned document\ncontains selectable\ttext.";
    expect(findPdfTextMatches(source, "document contains selectable")).toMatchObject([
      { text: "document\ncontains selectable" },
    ]);
  });

  it("returns useful context snippets without changing match offsets", () => {
    const source = "A".repeat(60) + " distinctive phrase " + "B".repeat(60);
    const [match] = findPdfTextMatches(source, "distinctive phrase");
    expect(match?.start).toBe(61);
    expect(match?.end).toBe(79);
    expect(match?.snippet.startsWith("…")).toBe(true);
    expect(match?.snippet.endsWith("…")).toBe(true);
    expect(match?.snippet).toContain("distinctive phrase");
  });

  it("returns no results for empty or missing queries", () => {
    expect(findPdfTextMatches("anything", "   ")).toEqual([]);
    expect(findPdfTextMatches("anything", "not here")).toEqual([]);
  });
});

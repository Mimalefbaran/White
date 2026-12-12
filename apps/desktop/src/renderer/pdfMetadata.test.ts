import { describe, expect, it } from "vitest";
import { readPdfPageCount } from "./pdfMetadata";

const toBuffer = (value: string) => new TextEncoder().encode(value).buffer;

describe("readPdfPageCount", () => {
  it("uses the page tree count when available", () => {
    const pdf = "%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Count 18 /Kids [] >> endobj";
    expect(readPdfPageCount(toBuffer(pdf))).toBe(18);
  });

  it("falls back to counting uncompressed leaf page objects", () => {
    const pdf = "%PDF-1.4\n1 0 obj << /Type /Page /Parent 4 0 R >> endobj\n2 0 obj << /Type /Page /Parent 4 0 R >> endobj";
    expect(readPdfPageCount(toBuffer(pdf))).toBe(2);
  });

  it("does not invent a page count for compressed page trees", () => {
    expect(readPdfPageCount(toBuffer("%PDF-1.7\nstream\ncompressed object stream\nendstream"))).toBeNull();
  });
});

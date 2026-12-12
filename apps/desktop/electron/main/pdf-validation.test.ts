import { describe, expect, it } from "vitest";
import { parseSavePdfRequest } from "./pdf-validation";

const pdf = new TextEncoder().encode("%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj");

describe("PDF save request validation", () => {
  it("accepts a PDF and preserves its bytes", () => {
    const request = parseSavePdfRequest({ fileName: "report.pdf", data: pdf });
    expect(request.fileName).toBe("report.pdf");
    expect(request.data).toEqual(pdf);
  });

  it("normalizes the requested file name to a safe PDF basename", () => {
    expect(parseSavePdfRequest({ fileName: "../folder/my report", data: pdf }).fileName)
      .toBe("my report.pdf");
    expect(parseSavePdfRequest({ fileName: "report.PDF", data: pdf }).fileName)
      .toBe("report.PDF");
    expect(parseSavePdfRequest({ fileName: "", data: pdf }).fileName)
      .toBe("document.pdf");
  });

  it("rejects malformed, empty, non-PDF, and oversized payloads", () => {
    expect(() => parseSavePdfRequest(null)).toThrow();
    expect(() => parseSavePdfRequest({ fileName: "a.pdf", data: "bytes" })).toThrow(/data/);
    expect(() => parseSavePdfRequest({ fileName: "a.pdf", data: new Uint8Array() })).toThrow(/size/);
    expect(() => parseSavePdfRequest({ fileName: "a.pdf", data: new TextEncoder().encode("not pdf") })).toThrow(/PDF file/);
    expect(() => parseSavePdfRequest({ fileName: "a".repeat(201), data: pdf })).toThrow(/file name/);
  });
});

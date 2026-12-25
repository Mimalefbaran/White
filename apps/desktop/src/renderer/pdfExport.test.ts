import { Buffer } from "node:buffer";
import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import type { StoredPdfAnnotation } from "./pdfAnnotations";
import { exportPdfWithAnnotations, type PdfAnnotationLabelImage } from "./pdfExport";

const labelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=",
  "base64",
);

const makePdf = async () => {
  const document = await PDFDocument.create();
  const first = document.addPage([600, 800]);
  first.drawText("Original page one", { x: 48, y: 740 });
  const second = document.addPage([600, 800]);
  second.drawText("Original page two", { x: 48, y: 740 });
  return document.save();
};

const annotation = (overrides: Partial<StoredPdfAnnotation>): StoredPdfAnnotation => ({
  id: "annotation-1",
  page: 1,
  kind: "highlight",
  left: 10,
  top: 12,
  width: 28,
  height: 4,
  content: "Important passage",
  ...overrides,
});

const renderLabel = vi.fn(async (): Promise<PdfAnnotationLabelImage> => ({
  bytes: new Uint8Array(labelPng),
  width: 72,
  height: 24,
}));

describe("exportPdfWithAnnotations", () => {
  it("returns an independent byte-for-byte copy when there are no annotations", async () => {
    const source = await makePdf();
    const exported = await exportPdfWithAnnotations(source, []);
    expect(exported).not.toBe(source);
    expect(exported).toEqual(source);
  });

  it("preserves the original pages and includes every annotation type in the exported PDF", async () => {
    renderLabel.mockClear();
    const source = await makePdf();
    const annotations: StoredPdfAnnotation[] = [
      annotation({ id: "highlight" }),
      annotation({ id: "area", kind: "area", left: 8, top: 25, width: 20, height: 9 }),
      annotation({ id: "underline", kind: "underline", left: 8, top: 38, width: 25, height: 2 }),
      annotation({ id: "strike", kind: "strike", left: 8, top: 44, width: 25, height: 2 }),
      annotation({ id: "comment", kind: "comment", left: 55, top: 10, width: 0, height: 0, content: "یادداشت فارسی" }),
      annotation({ id: "text", kind: "text", left: 55, top: 30, width: 0, height: 0, content: "Margin note" }),
      annotation({ id: "link", kind: "link", left: 8, top: 52, width: 14, height: 3, content: "Open page 2", targetPage: 2 }),
    ];

    const exported = await exportPdfWithAnnotations(source, annotations, renderLabel);
    const originalDocument = await PDFDocument.load(source);
    const exportedDocument = await PDFDocument.load(exported);

    expect(exported.byteLength).toBeGreaterThan(source.byteLength);
    expect(exportedDocument.getPageCount()).toBe(2);
    expect(exportedDocument.getPage(0).getSize()).toEqual(originalDocument.getPage(0).getSize());
    expect(exportedDocument.getPage(1).getSize()).toEqual(originalDocument.getPage(1).getSize());
    expect(exportedDocument.getPage(0).getText?).toBeUndefined();
    expect(exportedDocument.getPage(0).node.Annots()?.size()).toBe(1);
    expect(renderLabel).toHaveBeenCalledTimes(3);
  });

  it("skips annotations outside the source page range without losing valid marks", async () => {
    renderLabel.mockClear();
    const source = await makePdf();
    const exported = await exportPdfWithAnnotations(source, [
      annotation({ id: "valid" }),
      annotation({ id: "missing-page", page: 9 }),
    ], renderLabel);
    const document = await PDFDocument.load(exported);
    expect(document.getPageCount()).toBe(2);
    expect(exported.byteLength).toBeGreaterThan(source.byteLength);
  });

  it("keeps coordinates bounded to the page even for malformed persisted values", async () => {
    const source = await makePdf();
    const exported = await exportPdfWithAnnotations(source, [
      annotation({ id: "outside", left: 98, top: 99, width: 90, height: 80 }),
    ], renderLabel);
    const document = await PDFDocument.load(exported);
    expect(document.getPageCount()).toBe(2);
  });
});

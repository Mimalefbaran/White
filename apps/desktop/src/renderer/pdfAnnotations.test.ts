import { describe, expect, it, vi } from "vitest";
import {
  createPdfAnnotationStorageKey,
  readPdfAnnotations,
  writePdfAnnotations,
  type StoredPdfAnnotation,
} from "./pdfAnnotations";

const annotation: StoredPdfAnnotation = {
  id: "annotation-1",
  page: 2,
  kind: "highlight",
  left: 10,
  top: 20,
  width: 30,
  height: 5,
  content: "Important passage",
};

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

describe("PDF annotation storage", () => {
  it("uses a stable content fingerprint independent of file name", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.7 sample").buffer;
    const first = await createPdfAnnotationStorageKey(bytes);
    const second = await createPdfAnnotationStorageKey(bytes.slice(0));
    expect(first).toBe(second);
    expect(first).toMatch(/^kos:pdf-annotations:v1:[a-f0-9]{64}$/);
  });

  it("round-trips annotations and ignores malformed entries", () => {
    const storage = memoryStorage();
    expect(writePdfAnnotations(storage, "doc", [annotation])).toBe(true);
    expect(readPdfAnnotations(storage, "doc")).toEqual([annotation]);
    storage.setItem("bad", JSON.stringify([annotation, { ...annotation, page: -1 }, null]));
    expect(readPdfAnnotations(storage, "bad")).toEqual([annotation]);
  });

  it("treats corrupt JSON and storage exceptions as recoverable", () => {
    const broken = {
      getItem: () => "{",
      setItem: () => { throw new Error("quota exceeded"); },
    };
    expect(readPdfAnnotations(broken, "doc")).toEqual([]);
    expect(writePdfAnnotations(broken, "doc", [annotation])).toBe(false);
  });

  it("does not persist unsupported or malformed annotation records", () => {
    const storage = memoryStorage();
    expect(writePdfAnnotations(storage, "doc", [
      annotation,
      { ...annotation, id: "invalid", left: 120 },
    ])).toBe(true);
    expect(readPdfAnnotations(storage, "doc")).toEqual([annotation]);
  });
});

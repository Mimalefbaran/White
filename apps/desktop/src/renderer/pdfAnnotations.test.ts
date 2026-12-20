import { describe, expect, it } from "vitest";
import {
  MAX_ANNOTATION_CONTENT,
  MAX_EXCERPT_LENGTH,
  createPdfAnnotationStorageKey,
  describeAnnotationSaveIssue,
  excerptOf,
  loadPdfAnnotations,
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
    expect(writePdfAnnotations(storage, "doc", [annotation])).toEqual({ ok: true });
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
    expect(writePdfAnnotations(broken, "doc", [annotation])).toEqual({ ok: false, reason: "storage-unavailable", dropped: 0 });
  });

  it("does not persist unsupported or malformed annotation records, and reports them", () => {
    const storage = memoryStorage();
    expect(writePdfAnnotations(storage, "doc", [
      annotation,
      { ...annotation, id: "invalid", left: 120 },
    ])).toEqual({ ok: false, reason: "invalid-annotations", dropped: 1 });
    // The valid ones are still saved.
    expect(readPdfAnnotations(storage, "doc")).toEqual([annotation]);
  });

  it("rejects over-long content instead of silently truncating it", () => {
    const storage = memoryStorage();
    const tooLong = { ...annotation, id: "long", content: "x".repeat(MAX_ANNOTATION_CONTENT + 1) };
    expect(writePdfAnnotations(storage, "doc", [tooLong])).toMatchObject({ ok: false, dropped: 1 });
    expect(writePdfAnnotations(storage, "doc", [{ ...tooLong, content: "x".repeat(MAX_ANNOTATION_CONTENT) }])).toEqual({ ok: true });
  });

  it("tells a full storage apart from an unavailable one", () => {
    const full = { setItem: () => { throw new DOMException("The quota has been exceeded.", "QuotaExceededError"); } };
    const firefoxFull = { setItem: () => { throw Object.assign(new Error("quota"), { name: "NS_ERROR_DOM_QUOTA_REACHED" }); } };
    const denied = { setItem: () => { throw new DOMException("denied", "SecurityError"); } };
    expect(writePdfAnnotations(full, "doc", [annotation])).toMatchObject({ reason: "storage-full" });
    expect(writePdfAnnotations(firefoxFull, "doc", [annotation])).toMatchObject({ reason: "storage-full" });
    expect(writePdfAnnotations(denied, "doc", [annotation])).toMatchObject({ reason: "storage-unavailable" });
  });
});

describe("loadPdfAnnotations", () => {
  it("separates an unreadable storage from an empty or corrupt entry", () => {
    const failing = { getItem: () => { throw new DOMException("denied", "SecurityError"); } };
    expect(loadPdfAnnotations(failing, "doc")).toEqual({ annotations: [], readable: false });
    expect(loadPdfAnnotations(memoryStorage(), "doc")).toEqual({ annotations: [], readable: true });
    expect(loadPdfAnnotations({ getItem: () => "{" }, "doc")).toEqual({ annotations: [], readable: true });
    expect(loadPdfAnnotations({ getItem: () => "{\"not\":\"an array\"}" }, "doc")).toEqual({ annotations: [], readable: true });
  });

  it("returns the same annotations readPdfAnnotations does", () => {
    const storage = memoryStorage();
    writePdfAnnotations(storage, "doc", [annotation]);
    expect(loadPdfAnnotations(storage, "doc")).toEqual({ annotations: [annotation], readable: true });
  });
});

describe("excerptOf", () => {
  it("collapses whitespace and leaves short text alone", () => {
    expect(excerptOf("  a   spaced\n quote  ")).toBe("a spaced quote");
    expect(excerptOf("")).toBe("");
  });

  it("caps long text on a word boundary with an ellipsis", () => {
    const text = Array.from({ length: 200 }, (_, index) => `word${index}`).join(" ");
    const excerpt = excerptOf(text);
    expect(Array.from(excerpt).length).toBeLessThanOrEqual(MAX_EXCERPT_LENGTH);
    expect(excerpt.endsWith("…")).toBe(true);
    expect(excerpt.slice(0, -1).split(" ").every((token) => /^word\d+$/.test(token))).toBe(true);
  });

  it("never splits an emoji or Persian text mid-character", () => {
    const emoji = excerptOf("😀".repeat(500), 10);
    expect(Array.from(emoji)).toHaveLength(10);
    expect(emoji).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
    const persian = excerptOf("این یک جمله‌ی فارسی است ".repeat(40), 50);
    expect(Array.from(persian).length).toBeLessThanOrEqual(50);
    expect(persian.endsWith("…")).toBe(true);
  });

  it("is always short enough to store, for any selection size", () => {
    expect(excerptOf("x".repeat(1_000_000)).length).toBeLessThanOrEqual(MAX_EXCERPT_LENGTH);
  });
});

describe("describeAnnotationSaveIssue", () => {
  it("is silent on success and specific on every failure", () => {
    expect(describeAnnotationSaveIssue({ ok: true })).toBeNull();
    expect(describeAnnotationSaveIssue({ ok: false, reason: "storage-full", dropped: 0 })).toMatch(/storage is full/);
    expect(describeAnnotationSaveIssue({ ok: false, reason: "storage-unavailable", dropped: 0 })).toMatch(/unavailable/);
    expect(describeAnnotationSaveIssue({ ok: false, reason: "invalid-annotations", dropped: 1 })).toMatch(/^1 annotation was not saved because it is/);
    expect(describeAnnotationSaveIssue({ ok: false, reason: "invalid-annotations", dropped: 3 })).toMatch(/^3 annotations were not saved because they are/);
  });
});

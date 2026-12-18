import { describe, expect, it } from "vitest";
import { MAX_OCR_IMAGE_BYTES, parseRecognizeTextRequest, readPngSize } from "./ocr-validation";

/** A minimal PNG header (signature + IHDR); enough for validation, not decodable. */
function pngHeader(width: number, height: number, extraBytes = 0): Uint8Array {
  const bytes = new Uint8Array(33 + extraBytes);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12); // "IHDR"
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

describe("readPngSize", () => {
  it("reads the dimensions from the IHDR chunk", () => {
    expect(readPngSize(pngHeader(1700, 600))).toEqual({ width: 1700, height: 600 });
  });

  it("rejects non-PNG, truncated and malformed headers", () => {
    expect(readPngSize(new Uint8Array(40))).toBeNull();
    expect(readPngSize(pngHeader(10, 10).subarray(0, 20))).toBeNull();
    const wrongChunk = pngHeader(100, 100);
    wrongChunk.set([0x49, 0x44, 0x41, 0x54], 12); // "IDAT" instead of "IHDR"
    expect(readPngSize(wrongChunk)).toBeNull();
  });

  it("works on a view into a larger buffer", () => {
    const outer = new Uint8Array(100);
    outer.set(pngHeader(320, 240), 10);
    expect(readPngSize(outer.subarray(10, 70))).toEqual({ width: 320, height: 240 });
  });
});

describe("parseRecognizeTextRequest", () => {
  it("accepts a bounded PNG with a known language set", () => {
    const image = pngHeader(2000, 2600);
    expect(parseRecognizeTextRequest({ image, languages: "eng+fas" }))
      .toEqual({ image, languages: "eng+fas", width: 2000, height: 2600 });
    expect(parseRecognizeTextRequest({ image, languages: "fas" }).languages).toBe("fas");
  });

  it("rejects unknown or injected language values", () => {
    const image = pngHeader(800, 800);
    for (const languages of ["deu", "eng+deu", "../../etc/passwd", "", undefined, 5, ["eng"]]) {
      expect(() => parseRecognizeTextRequest({ image, languages })).toThrow("language");
    }
  });

  it("rejects non-binary, empty, oversized and non-PNG images", () => {
    expect(() => parseRecognizeTextRequest({ image: "abc", languages: "eng" })).toThrow();
    expect(() => parseRecognizeTextRequest({ image: new Uint8Array(0), languages: "eng" })).toThrow("size");
    expect(() => parseRecognizeTextRequest({ image: new Uint8Array(MAX_OCR_IMAGE_BYTES + 1), languages: "eng" })).toThrow("size");
    expect(() => parseRecognizeTextRequest({ image: new Uint8Array(64), languages: "eng" })).toThrow("PNG");
  });

  it("rejects absurd, tiny and decompression-bomb dimensions", () => {
    for (const [w, h] of [[8, 800], [800, 8], [20_000, 100], [9_000, 9_000]] as const) {
      expect(() => parseRecognizeTextRequest({ image: pngHeader(w, h), languages: "eng" })).toThrow("dimensions");
    }
  });

  it("rejects non-object payloads", () => {
    for (const raw of [null, undefined, "x", 3, [], true]) {
      expect(() => parseRecognizeTextRequest(raw)).toThrow();
    }
  });
});

import { describe, expect, it, vi } from "vitest";
import type { RecognizeTextRequest, RecognizeTextResponse } from "../shared/ipc";
import {
  OCR_MAX_CONSECUTIVE_FAILURES,
  OCR_MAX_LONG_SIDE,
  OCR_MAX_PIXELS,
  OCR_MIN_LONG_SIDE,
  PdfOcrController,
  hasTooLittleText,
  isRtlText,
  layoutOcrLines,
  ocrPageText,
  ocrRenderScale,
  textFromItems,
  type OcrPageStore,
  type OcrPageText,
} from "./pdfOcr";

const response = (...texts: string[]): RecognizeTextResponse => ({
  width: 1000,
  height: 2000,
  lines: texts.map((text, index) => ({
    text, confidence: 90, x0: 100, y0: 200 + index * 100, x1: 600, y1: 260 + index * 100,
  })),
});

describe("isRtlText", () => {
  it("classifies by the majority script, ignoring digits and punctuation", () => {
    expect(isRtlText("این یک سند است.")).toBe(true);
    expect(isRtlText("نسخه 2 از 10 صفحه")).toBe(true);
    expect(isRtlText("The quick brown fox")).toBe(false);
    expect(isRtlText("12 / 34")).toBe(false);
    expect(isRtlText("فصل ۳ Introduction to Biology and more")).toBe(false);
    expect(isRtlText("שלום עולם")).toBe(true);
  });
});

describe("hasTooLittleText", () => {
  it("flags image-only pages but not pages with real text", () => {
    expect(hasTooLittleText("")).toBe(true);
    expect(hasTooLittleText("   \n  ")).toBe(true);
    expect(hasTooLittleText("12")).toBe(true); // a lone page number
    expect(hasTooLittleText("Chapter 1: An introduction to genomics")).toBe(false);
    expect(hasTooLittleText("فصل اول: مقدمه ای بر ژنومیکس")).toBe(false);
  });
});

describe("textFromItems", () => {
  it("joins text items and skips markers without a string", () => {
    expect(textFromItems([{ str: "Hello" }, { type: "beginMarkedContent" }, { str: "world" }, null, 3]))
      .toBe("Hello  world  ");
  });
});

describe("ocrRenderScale", () => {
  const pixels = (w: number, h: number) => {
    const scale = ocrRenderScale(w, h);
    return { scale, width: w * scale, height: h * scale };
  };

  it("targets ~250 DPI for Letter and A4", () => {
    expect(pixels(612, 792).scale).toBeCloseTo(250 / 72, 5);
    expect(pixels(595, 842).height).toBeLessThanOrEqual(OCR_MAX_LONG_SIDE);
  });

  it("enlarges small pages so text stays legible", () => {
    const { height } = pixels(200, 300);
    expect(height).toBeGreaterThanOrEqual(OCR_MIN_LONG_SIDE - 1);
  });

  it("caps huge pages by side length and total pixels", () => {
    const poster = pixels(2000, 3000);
    expect(Math.max(poster.width, poster.height)).toBeLessThanOrEqual(OCR_MAX_LONG_SIDE + 1);
    const square = pixels(5000, 5000);
    expect(square.width * square.height).toBeLessThanOrEqual(OCR_MAX_PIXELS * 1.001);
  });

  it("never returns an unusable scale for degenerate sizes", () => {
    expect(ocrRenderScale(0, 0)).toBe(1);
    expect(ocrRenderScale(-5, 10)).toBeGreaterThan(0);
  });
});

describe("layoutOcrLines", () => {
  it("converts pixel boxes into page fractions and tags direction", () => {
    const [english, persian] = layoutOcrLines(response("Hello there", "سلام دنیا"));
    expect(english).toMatchObject({ text: "Hello there", left: 0.1, width: 0.5, rtl: false });
    expect(english?.top).toBeCloseTo(0.1, 5);
    expect(english?.height).toBeCloseTo(0.03, 5);
    expect(persian?.rtl).toBe(true);
  });

  it("drops empty and inverted lines and survives a zero-sized image", () => {
    const messy: RecognizeTextResponse = {
      width: 1000, height: 1000,
      lines: [
        { text: "  ", confidence: 90, x0: 0, y0: 0, x1: 10, y1: 10 },
        { text: "flipped", confidence: 90, x0: 500, y0: 0, x1: 100, y1: 10 },
        { text: "ok", confidence: 90, x0: -50, y0: 0, x1: 2000, y1: 10 },
      ],
    };
    const lines = layoutOcrLines(messy);
    expect(lines.map((line) => line.text)).toEqual(["ok"]);
    expect(lines[0]).toMatchObject({ left: 0, width: 1 });
    expect(layoutOcrLines({ width: 0, height: 0, lines: messy.lines })).toEqual([]);
  });

  it("builds plain page text, one row per line", () => {
    expect(ocrPageText({ lines: layoutOcrLines(response("one", "two")) })).toBe("one\ntwo");
  });
});

function makeController(overrides: Partial<ConstructorParameters<typeof PdfOcrController>[0]> = {}) {
  const recognize = vi.fn(async (_request: RecognizeTextRequest) => response("line"));
  const renderPng = vi.fn(async (_page: number) => new Uint8Array([1]));
  const controller = new PdfOcrController({ languages: "eng+fas", renderPng, recognize, ...overrides });
  return { controller, recognize, renderPng };
}

describe("PdfOcrController", () => {
  it("renders and recognizes a page once, then serves it from cache", async () => {
    const { controller, recognize, renderPng } = makeController();
    expect(controller.cached(3)).toBeUndefined();
    const first = await controller.recognizePage(3);
    const second = await controller.recognizePage(3);
    expect(second).toBe(first);
    expect(controller.cached(3)).toBe(first);
    expect(renderPng).toHaveBeenCalledTimes(1);
    expect(recognize).toHaveBeenCalledTimes(1);
    expect(recognize.mock.calls[0]?.[0].languages).toBe("eng+fas");
  });

  it("shares one job between concurrent requests for the same page", async () => {
    const { controller, recognize } = makeController();
    const [a, b, c] = await Promise.all([
      controller.recognizePage(1), controller.recognizePage(1), controller.recognizePage(2),
    ]);
    expect(a).toBe(b);
    expect(c.page).toBe(2);
    expect(recognize).toHaveBeenCalledTimes(2);
  });

  it("does not cache failures, so the next request retries", async () => {
    let attempt = 0;
    const { controller } = makeController({
      recognize: async () => { attempt += 1; if (attempt === 1) throw new Error("boom"); return response("ok"); },
    });
    await expect(controller.recognizePage(1)).rejects.toThrow("boom");
    expect(controller.cached(1)).toBeUndefined();
    await expect(controller.recognizePage(1)).resolves.toMatchObject({ page: 1 });
  });

  it("uses a stored result without touching the engine, and saves new ones best-effort", async () => {
    const stored: OcrPageText = { page: 5, lines: layoutOcrLines(response("from disk")) };
    const store: OcrPageStore = {
      load: vi.fn(async (page: number) => (page === 5 ? stored : undefined)),
      save: vi.fn(async () => { throw new Error("quota exceeded"); }),
    };
    const { controller, recognize } = makeController({ store });
    expect(await controller.recognizePage(5)).toBe(stored);
    expect(recognize).not.toHaveBeenCalled();
    const fresh = await controller.recognizePage(6); // save() rejects, but reading is unaffected
    expect(fresh.page).toBe(6);
    expect(store.save).toHaveBeenCalledOnce();
  });

  it("ignores a broken store and falls back to recognizing", async () => {
    const store: OcrPageStore = {
      load: async () => { throw new Error("db closed"); },
      save: async () => undefined,
    };
    const { controller, recognize } = makeController({ store });
    await controller.recognizePage(1);
    expect(recognize).toHaveBeenCalledOnce();
  });
});

describe("PdfOcrController.recognizePages", () => {
  it("skips pages that already have text or a cached result and reports progress", async () => {
    const { controller, recognize } = makeController();
    await controller.recognizePage(4);
    recognize.mockClear();
    const progress: Array<[number, number]> = [];
    const result = await controller.recognizePages([1, 2, 3, 4], {
      isScanned: async (page) => page !== 2, // page 2 has a real text layer
      onProgress: ({ done, total }) => progress.push([done, total]),
    });
    expect(result).toMatchObject({ recognized: 2, skipped: 2, failed: [], cancelled: false, aborted: false });
    expect(recognize).toHaveBeenCalledTimes(2); // pages 1 and 3
    expect(progress).toEqual([[0, 4], [1, 4], [2, 4], [3, 4], [4, 4]]);
  });

  it("stops promptly when cancelled and keeps what was already recognized", async () => {
    const abort = new AbortController();
    const { controller } = makeController({
      recognize: async (request) => { if (request.image.length) abort.abort(); return response("x"); },
    });
    const result = await controller.recognizePages([1, 2, 3, 4], { isScanned: async () => true, signal: abort.signal });
    expect(result.cancelled).toBe(true);
    expect(result.recognized).toBe(1);
    expect(controller.cached(1)).toBeDefined();
    expect(controller.cached(2)).toBeUndefined();
  });

  it("records failed pages but keeps going past isolated failures", async () => {
    let call = 0;
    const { controller } = makeController({
      recognize: async () => { call += 1; if (call === 2) throw new Error("bad page"); return response("fine"); },
    });
    const result = await controller.recognizePages([1, 2, 3], { isScanned: async () => true });
    expect(result).toMatchObject({ recognized: 2, failed: [2], aborted: false, cancelled: false });
    expect(controller.cached(1)).toBeDefined();
    expect(controller.cached(2)).toBeUndefined();
    expect(controller.cached(3)).toBeDefined();
  });

  it("aborts after repeated consecutive failures instead of hammering a broken engine", async () => {
    const recognize = vi.fn(async (_request: RecognizeTextRequest): Promise<RecognizeTextResponse> => {
      throw new Error("engine down");
    });
    const { controller } = makeController({ recognize });
    const pages = Array.from({ length: 20 }, (_, index) => index + 1);
    const result = await controller.recognizePages(pages, { isScanned: async () => true });
    expect(result.aborted).toBe(true);
    expect(result.failed).toEqual([1, 2, 3]);
    expect(recognize).toHaveBeenCalledTimes(OCR_MAX_CONSECUTIVE_FAILURES);
  });

  it("resets the failure streak after a success", async () => {
    let call = 0;
    const { controller } = makeController({
      // fail, fail, ok, fail, fail, ok: never three in a row
      recognize: async () => { call += 1; if (call % 3 !== 0) throw new Error("flaky"); return response("ok"); },
    });
    const result = await controller.recognizePages([1, 2, 3, 4, 5, 6], { isScanned: async () => true });
    expect(result.aborted).toBe(false);
    expect(result).toMatchObject({ recognized: 2 });
    expect(result.failed).toEqual([1, 2, 4, 5]);
  });
});

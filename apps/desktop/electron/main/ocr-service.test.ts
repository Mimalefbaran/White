import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MIN_LINE_CONFIDENCE,
  OcrService,
  normalizeRecognizedLines,
  prepareLanguageData,
  tesseractWorkerOptions,
  type OcrWorkerFactory,
  type OcrWorkerHandle,
  type RawOcrBlock,
} from "./ocr-service";
import type { ParsedRecognizeTextRequest } from "./ocr-validation";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const request = (languages: ParsedRecognizeTextRequest["languages"] = "eng"): ParsedRecognizeTextRequest => ({
  image: new Uint8Array([1, 2, 3]),
  languages,
  width: 1000,
  height: 800,
});

const block = (...lines: Array<[string, number, [number, number, number, number]]>): RawOcrBlock => ({
  paragraphs: [{
    lines: lines.map(([text, confidence, [x0, y0, x1, y1]]) => ({ text, confidence, bbox: { x0, y0, x1, y1 } })),
  }],
});

describe("normalizeRecognizedLines", () => {
  const bounds = { width: 1000, height: 800 };

  it("keeps reading order and trims whitespace", () => {
    const lines = normalizeRecognizedLines([
      block(["  Hello   world \n", 92.4, [10, 20, 200, 60]], ["Second line", 88, [10, 70, 180, 110]]),
    ], bounds);
    expect(lines).toEqual([
      { text: "Hello world", confidence: 92, x0: 10, y0: 20, x1: 200, y1: 60 },
      { text: "Second line", confidence: 88, x0: 10, y0: 70, x1: 180, y1: 110 },
    ]);
  });

  it("drops empty, symbol-only and low-confidence lines", () => {
    const lines = normalizeRecognizedLines([
      block(
        ["", 95, [0, 0, 10, 10]],
        ["— — — |", 95, [0, 0, 100, 10]],
        ["noise", MIN_LINE_CONFIDENCE - 1, [0, 20, 100, 40]],
        ["real", MIN_LINE_CONFIDENCE, [0, 50, 100, 70]],
      ),
    ], bounds);
    expect(lines.map((line) => line.text)).toEqual(["real"]);
  });

  it("clamps boxes to the image and drops degenerate ones", () => {
    const lines = normalizeRecognizedLines([
      block(
        ["edge", 90, [-5, -5, 1200, 900]],
        ["flat", 90, [100, 100, 100, 140]],
        ["inverted", 90, [300, 50, 200, 90]],
      ),
    ], bounds);
    expect(lines).toEqual([{ text: "edge", confidence: 90, x0: 0, y0: 0, x1: 1000, y1: 800 }]);
  });

  it("strips bidi control marks but keeps ZWNJ and Persian digits", () => {
    const [line] = normalizeRecognizedLines([
      block(["\u200fمی\u200cشود ۱۲ \u200eabc\u202c", 80, [0, 0, 50, 20]]),
    ], bounds);
    expect(line?.text).toBe("می\u200cشود ۱۲ abc");
  });

  it("handles blocks without paragraphs", () => {
    expect(normalizeRecognizedLines([{ paragraphs: [] }], bounds)).toEqual([]);
  });
});

describe("tesseractWorkerOptions", () => {
  it("only ever points the engine at a local directory and disables any download cache", () => {
    const options = tesseractWorkerOptions("/data/ocr");
    expect(options.langPath).toBe("/data/ocr");
    expect(options.langPath).not.toMatch(/^[a-z]+:\/\//i);
    expect(options.cacheMethod).toBe("none");
  });
});

describe("prepareLanguageData", () => {
  const dirs: string[] = [];
  const temp = () => { const dir = mkdtempSync(join(tmpdir(), "kos-ocr-test-")); dirs.push(dir); return dir; };
  afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

  it("copies each language into one directory and repairs truncated copies", () => {
    const source = temp();
    const target = join(temp(), "ocr-data");
    writeFileSync(join(source, "a.gz"), "AAAA");
    writeFileSync(join(source, "b.gz"), "BBBBBB");
    const files = { eng: join(source, "a.gz"), fas: join(source, "b.gz") };

    expect(prepareLanguageData(target, files)).toBe(target);
    expect(readFileSync(join(target, "eng.traineddata.gz"), "utf8")).toBe("AAAA");
    expect(readFileSync(join(target, "fas.traineddata.gz"), "utf8")).toBe("BBBBBB");

    writeFileSync(join(target, "fas.traineddata.gz"), "BB"); // simulated interrupted copy
    prepareLanguageData(target, files);
    expect(readFileSync(join(target, "fas.traineddata.gz"), "utf8")).toBe("BBBBBB");
  });

  it("fails clearly when bundled data is missing", () => {
    const empty = temp();
    mkdirSync(join(empty, "x"));
    expect(() => prepareLanguageData(join(empty, "out"), { eng: join(empty, "missing.gz") }))
      .toThrow("language data is missing");
  });
});

describe("OcrService", () => {
  const services: OcrService[] = [];
  const make = (factory: OcrWorkerFactory, options?: ConstructorParameters<typeof OcrService>[1]) => {
    const service = new OcrService(factory, options);
    services.push(service);
    return service;
  };
  afterEach(async () => {
    vi.useRealTimers();
    for (const service of services.splice(0)) await service.dispose();
  });

  function fakeEngine(behaviour: (call: number) => Promise<RawOcrBlock[]> | RawOcrBlock[] = () => []) {
    const state = { created: [] as string[], terminated: 0, calls: 0, active: 0, maxActive: 0 };
    const factory: OcrWorkerFactory = async (languages) => {
      state.created.push(languages);
      const handle: OcrWorkerHandle = {
        async recognize() {
          state.calls += 1;
          state.active += 1;
          state.maxActive = Math.max(state.maxActive, state.active);
          try { return await behaviour(state.calls); } finally { state.active -= 1; }
        },
        async terminate() { state.terminated += 1; },
      };
      return handle;
    };
    return { state, factory };
  }

  it("returns normalized lines with the image size", async () => {
    const { factory } = fakeEngine(() => [block(["Hello", 90, [10, 10, 100, 40]])]);
    const result = await make(factory).recognize(request());
    expect(result).toEqual({
      width: 1000, height: 800,
      lines: [{ text: "Hello", confidence: 90, x0: 10, y0: 10, x1: 100, y1: 40 }],
    });
  });

  it("runs jobs strictly one at a time, in order", async () => {
    const { state, factory } = fakeEngine(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return [];
    });
    const service = make(factory);
    await Promise.all([service.recognize(request()), service.recognize(request()), service.recognize(request())]);
    expect(state.calls).toBe(3);
    expect(state.maxActive).toBe(1);
  });

  it("reuses the worker for the same languages and replaces it when they change", async () => {
    const { state, factory } = fakeEngine();
    const service = make(factory);
    await service.recognize(request("eng+fas"));
    await service.recognize(request("eng+fas"));
    expect(state.created).toEqual(["eng+fas"]);
    await service.recognize(request("fas"));
    expect(state.created).toEqual(["eng+fas", "fas"]);
    expect(state.terminated).toBe(1);
  });

  it("replaces the worker after a failure and keeps serving later pages", async () => {
    const { state, factory } = fakeEngine((call) => {
      if (call === 1) throw new Error("engine crashed");
      return [block(["ok", 90, [0, 0, 10, 10]])];
    });
    const service = make(factory);
    await expect(service.recognize(request())).rejects.toThrow("engine crashed");
    expect(state.terminated).toBe(1);
    const result = await service.recognize(request());
    expect(result.lines).toHaveLength(1);
    expect(state.created).toHaveLength(2);
  });

  it("abandons a hung job after the timeout and recovers", async () => {
    const { state, factory } = fakeEngine((call) => (call === 1 ? new Promise<RawOcrBlock[]>(() => {}) : []));
    const service = make(factory, { jobTimeoutMs: 20 });
    await expect(service.recognize(request())).rejects.toThrow("timed out");
    expect(state.terminated).toBe(1);
    await expect(service.recognize(request())).resolves.toMatchObject({ lines: [] });
  });

  it("frees the engine after an idle period and restarts it on demand", async () => {
    vi.useFakeTimers();
    const { state, factory } = fakeEngine();
    const service = make(factory, { idleTimeoutMs: 1000 });
    await service.recognize(request());
    expect(state.terminated).toBe(0);
    await vi.advanceTimersByTimeAsync(1001);
    expect(state.terminated).toBe(1);
    await service.recognize(request());
    expect(state.created).toHaveLength(2);
  });

  it("rejects new work when the queue is full", async () => {
    const { factory } = fakeEngine(() => new Promise<RawOcrBlock[]>((resolve) => setTimeout(() => resolve([]), 30)));
    const service = make(factory, { maxQueued: 2 });
    const first = service.recognize(request());
    const second = service.recognize(request());
    await expect(service.recognize(request())).rejects.toThrow("busy");
    await Promise.all([first, second]);
  });

  it("refuses work after dispose and releases the worker", async () => {
    const { state, factory } = fakeEngine();
    const service = make(factory);
    await service.recognize(request());
    await service.dispose();
    expect(state.terminated).toBe(1);
    await expect(service.recognize(request())).rejects.toThrow("shutting down");
  });
});

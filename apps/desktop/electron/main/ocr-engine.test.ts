import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OcrService, createTesseractWorkerFactory, prepareLanguageData } from "./ocr-service";
import { parseRecognizeTextRequest } from "./ocr-validation";

/**
 * End-to-end check of the real engine with the language data that ships with
 * the app: validation -> service -> Tesseract (WASM, offline) -> normalized lines.
 */
const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, "__fixtures__", "ocr", name)));

describe("bundled OCR engine", () => {
  let dataDir: string;
  let service: OcrService;

  beforeAll(() => {
    dataDir = mkdtempSync(join(tmpdir(), "kos-ocr-engine-"));
    service = new OcrService(createTesseractWorkerFactory(prepareLanguageData(dataDir)));
  });
  afterAll(async () => {
    await service.dispose();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("reads English lines in order, with boxes inside the image", async () => {
    const result = await service.recognize(
      parseRecognizeTextRequest({ image: fixture("english-lines.png"), languages: "eng" }),
    );
    expect(result.width).toBe(1700);
    expect(result.height).toBe(600);
    expect(result.lines.map((line) => line.text)).toEqual([
      "The quick brown fox jumps over the lazy dog.",
      "Scanned documents contain no selectable text.",
      "Hover translation needs a real text layer.",
    ]);
    for (const line of result.lines) {
      expect(line.confidence).toBeGreaterThan(60);
      expect(line.x0).toBeGreaterThanOrEqual(0);
      expect(line.x1).toBeLessThanOrEqual(result.width);
      expect(line.y1).toBeLessThanOrEqual(result.height);
      expect(line.x1).toBeGreaterThan(line.x0);
    }
    // Reading order is top to bottom.
    expect(result.lines.map((line) => line.y0)).toEqual([...result.lines.map((line) => line.y0)].sort((a, b) => a - b));
  }, 60_000);

  it("reads right-to-left Persian in logical order (ZWNJ-free, digits intact)", async () => {
    const result = await service.recognize(
      parseRecognizeTextRequest({ image: fixture("persian-lines.png"), languages: "eng+fas" }),
    );
    expect(result.lines.map((line) => line.text)).toEqual([
      "این یک سند اسکن شده است.",
      "ترجمه با نگه داشتن ماوس انجام می شود.",
      "نسخه 2 از 10 صفحه",
    ]);
    // The text is right-aligned in the fixture, so every box hugs the right side.
    for (const line of result.lines) expect(line.x1).toBeGreaterThan(result.width * 0.8);
  }, 60_000);

  it("keeps English accurate when Persian is enabled too (the default set)", async () => {
    const result = await service.recognize(
      parseRecognizeTextRequest({ image: fixture("english-lines.png"), languages: "eng+fas" }),
    );
    expect(result.lines[0]?.text).toBe("The quick brown fox jumps over the lazy dog.");
  }, 60_000);

  it("returns no lines for a blank page instead of failing", async () => {
    const result = await service.recognize(
      parseRecognizeTextRequest({ image: fixture("blank-page.png"), languages: "eng" }),
    );
    expect(result.lines).toEqual([]);
  }, 60_000);

  it("rejects a corrupt image cleanly (no uncaught exception) and keeps working", async () => {
    // Valid PNG header, destroyed pixel data: passes validation, fails inside the engine.
    const corrupt = fixture("english-lines.png").slice(0, 400);
    corrupt.fill(0, 60);
    const uncaught: unknown[] = [];
    const onUncaught = (error: unknown) => uncaught.push(error);
    process.on("uncaughtException", onUncaught);
    try {
      await expect(service.recognize(
        parseRecognizeTextRequest({ image: corrupt, languages: "eng" }),
      )).rejects.toThrow();
      // Give any stray async throw a chance to surface before asserting.
      await new Promise((resolve) => setTimeout(resolve, 200));
    } finally {
      process.off("uncaughtException", onUncaught);
    }
    expect(uncaught).toEqual([]);

    const recovered = await service.recognize(
      parseRecognizeTextRequest({ image: fixture("english-lines.png"), languages: "eng" }),
    );
    expect(recovered.lines[0]?.text).toBe("The quick brown fox jumps over the lazy dog.");
  }, 60_000);
});

import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createWorker, OEM } from "tesseract.js";
import type { OcrLanguages, RecognizedLine, RecognizeTextResponse } from "../../src/shared/ipc";
import type { ParsedRecognizeTextRequest } from "./ocr-validation";

/**
 * Local OCR. Everything runs in the main process against language data that
 * ships inside the app, so recognition needs no network and the renderer's
 * strict CSP (no `connect-src`, no `wasm-unsafe-eval`) stays untouched.
 */

/** Lines below this engine confidence are almost always scan noise or borders. */
export const MIN_LINE_CONFIDENCE = 30;
/** Language data variant: compact LSTM models with the best accuracy/size trade-off. */
export const LANGUAGE_DATA_VARIANT = "4.0.0_best_int";

const DEFAULT_IDLE_TIMEOUT_MS = 45_000;
const DEFAULT_JOB_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_QUEUED = 64;

/** Bidi controls that Tesseract inserts into mixed-direction lines; they break text search. */
const BIDI_CONTROLS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export interface RawOcrBlock {
  paragraphs: Array<{
    lines: Array<{
      text: string;
      confidence: number;
      bbox: { x0: number; y0: number; x1: number; y1: number };
    }>;
  }>;
}

export interface OcrWorkerHandle {
  recognize(image: Uint8Array): Promise<RawOcrBlock[]>;
  terminate(): Promise<unknown>;
}

export type OcrWorkerFactory = (languages: OcrLanguages) => Promise<OcrWorkerHandle>;

/**
 * Flatten the engine's block/paragraph/line tree into reading-order lines,
 * dropping empty, noisy and degenerate ones and clamping boxes to the image.
 */
export function normalizeRecognizedLines(
  blocks: readonly RawOcrBlock[],
  bounds: { width: number; height: number },
): RecognizedLine[] {
  const lines: RecognizedLine[] = [];
  const clamp = (value: number, max: number) => Math.min(max, Math.max(0, Math.round(value)));
  for (const block of blocks) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        const text = line.text.replace(BIDI_CONTROLS, "").replace(/\s+/g, " ").trim();
        if (!text || !HAS_LETTER_OR_DIGIT.test(text)) continue;
        if (!Number.isFinite(line.confidence) || line.confidence < MIN_LINE_CONFIDENCE) continue;
        const x0 = clamp(line.bbox.x0, bounds.width);
        const y0 = clamp(line.bbox.y0, bounds.height);
        const x1 = clamp(line.bbox.x1, bounds.width);
        const y1 = clamp(line.bbox.y1, bounds.height);
        if (x1 <= x0 || y1 <= y0) continue;
        lines.push({ text, confidence: Math.round(line.confidence), x0, y0, x1, y1 });
      }
    }
  }
  return lines;
}

/** Where the language data files live inside the installed packages. */
export function bundledLanguageFiles(): Record<"eng" | "fas", string> {
  const require = createRequire(__filename);
  const file = (language: "eng" | "fas") =>
    join(
      dirname(require.resolve(`@tesseract.js-data/${language}/package.json`)),
      LANGUAGE_DATA_VARIANT,
      `${language}.traineddata.gz`,
    );
  return { eng: file("eng"), fas: file("fas") };
}

/**
 * The engine loads every language from one directory, but the data ships as
 * one package per language. Copy the files into a single local directory
 * (skipping files that are already complete) and return it.
 */
export function prepareLanguageData(
  targetDir: string,
  files: Record<string, string> = bundledLanguageFiles(),
): string {
  mkdirSync(targetDir, { recursive: true });
  for (const [language, source] of Object.entries(files)) {
    if (!existsSync(source)) throw new Error(`Bundled OCR language data is missing: ${language}`);
    const target = join(targetDir, `${language}.traineddata.gz`);
    // A size mismatch also repairs a copy that was interrupted half-way.
    if (!existsSync(target) || statSync(target).size !== statSync(source).size) {
      copyFileSync(source, target);
    }
  }
  return targetDir;
}

/** Options that keep the engine strictly offline: local data directory, no cache layer. */
export function tesseractWorkerOptions(languageDir: string) {
  return {
    langPath: languageDir,
    cachePath: languageDir,
    cacheMethod: "none",
    gzip: true,
    // By default the engine rethrows every worker error from inside an event
    // handler, which surfaces as an *uncaught exception in the main process*
    // (in addition to rejecting the call). The rejection is all we need.
    errorHandler: () => undefined,
  } as const;
}

export function createTesseractWorkerFactory(languageDir: string): OcrWorkerFactory {
  return async (languages) => {
    const worker = await createWorker(languages, OEM.LSTM_ONLY, tesseractWorkerOptions(languageDir));
    return {
      async recognize(image) {
        const buffer = Buffer.from(image.buffer, image.byteOffset, image.byteLength);
        const { data } = await worker.recognize(buffer, {}, { blocks: true });
        return data.blocks ?? [];
      },
      terminate: () => worker.terminate(),
    };
  };
}

export interface OcrServiceOptions {
  /** Free the engine (~100+ MB) after this much inactivity. */
  idleTimeoutMs?: number;
  /** A job that runs longer than this is abandoned and its worker replaced. */
  jobTimeoutMs?: number;
  maxQueued?: number;
}

/**
 * Runs one recognition at a time (the engine is CPU-bound), reuses the worker
 * while the language set is unchanged, and replaces it after any failure so a
 * bad page can never poison later ones.
 */
export class OcrService {
  private current: { languages: OcrLanguages; handle: Promise<OcrWorkerHandle> } | null = null;
  private tail: Promise<unknown> = Promise.resolve();
  private queued = 0;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private readonly idleTimeoutMs: number;
  private readonly jobTimeoutMs: number;
  private readonly maxQueued: number;

  constructor(private readonly factory: OcrWorkerFactory, options: OcrServiceOptions = {}) {
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.jobTimeoutMs = options.jobTimeoutMs ?? DEFAULT_JOB_TIMEOUT_MS;
    this.maxQueued = options.maxQueued ?? DEFAULT_MAX_QUEUED;
  }

  recognize(request: ParsedRecognizeTextRequest): Promise<RecognizeTextResponse> {
    if (this.disposed) return Promise.reject(new Error("Text recognition is shutting down"));
    if (this.queued >= this.maxQueued) {
      return Promise.reject(new Error("Text recognition is busy. Try again in a moment."));
    }
    this.queued += 1;
    const job = this.tail.then(() => this.run(request)).finally(() => {
      this.queued -= 1;
    });
    this.tail = job.catch(() => undefined);
    return job;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.clearIdleTimer();
    await this.tail;
    await this.discardWorker();
  }

  private async run(request: ParsedRecognizeTextRequest): Promise<RecognizeTextResponse> {
    if (this.disposed) throw new Error("Text recognition is shutting down");
    this.clearIdleTimer();
    try {
      const handle = await this.workerFor(request.languages);
      const blocks = await this.withTimeout(handle.recognize(request.image));
      return {
        width: request.width,
        height: request.height,
        lines: normalizeRecognizedLines(blocks, request),
      };
    } catch (error) {
      await this.discardWorker();
      throw error instanceof Error ? error : new Error("Text recognition failed");
    } finally {
      this.armIdleTimer();
    }
  }

  private async workerFor(languages: OcrLanguages): Promise<OcrWorkerHandle> {
    if (this.current && this.current.languages !== languages) await this.discardWorker();
    if (!this.current) {
      this.current = { languages, handle: this.factory(languages) };
    }
    return this.current.handle;
  }

  private async discardWorker(): Promise<void> {
    const current = this.current;
    this.current = null;
    if (!current) return;
    try {
      const handle = await current.handle;
      await handle.terminate();
    } catch {
      // The worker failed to start or is already gone; nothing is left to release.
    }
  }

  private withTimeout<T>(work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Text recognition timed out")), this.jobTimeoutMs);
    });
    return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
  }

  private armIdleTimer(): void {
    this.clearIdleTimer();
    if (this.disposed || !this.current) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = undefined;
      // A job may have started between the timer firing and this callback.
      if (this.queued === 0) void this.discardWorker();
    }, this.idleTimeoutMs);
    this.idleTimer.unref?.();
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== undefined) clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
  }
}

/**
 * The production service: language data is copied into `<dataDir>` on first use
 * (not at startup, so launching the app stays fast) and the engine itself is
 * only started when a page is actually recognized.
 */
export function createBundledOcrService(dataDir: string, options?: OcrServiceOptions): OcrService {
  let factory: OcrWorkerFactory | undefined;
  return new OcrService((languages) => {
    factory ??= createTesseractWorkerFactory(prepareLanguageData(dataDir));
    return factory(languages);
  }, options);
}

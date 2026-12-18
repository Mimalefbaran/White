import type { PDFDocumentProxy } from "pdfjs-dist";
import type {
  OcrLanguages,
  RecognizeTextRequest,
  RecognizeTextResponse,
} from "../shared/ipc";

/**
 * Text recognition for scanned PDF pages. The engine itself runs in the main
 * process (offline); this module decides *which* pages need it, renders them
 * at a useful resolution, and turns the result into a resolution-independent
 * line layout that becomes the page's text layer — so selection, search,
 * Read aloud and hover translation all work on scans exactly like on text PDFs.
 */

/** A page with fewer letters/digits than this in its text layer is treated as a scan. */
export const OCR_MIN_TEXT_CHARS = 12;
/** ~250 DPI is the sweet spot for Tesseract; more only costs time and memory. */
export const OCR_TARGET_DPI = 250;
export const OCR_MIN_LONG_SIDE = 1600;
export const OCR_MAX_LONG_SIDE = 3600;
export const OCR_MAX_PIXELS = 12_000_000;
/** Give up a bulk run after this many pages fail in a row (engine is broken, not the page). */
export const OCR_MAX_CONSECUTIVE_FAILURES = 3;

/** One recognized line, positioned as fractions (0–1) of the page, so it survives any zoom. */
export interface OcrLineLayout {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
  rtl: boolean;
  confidence: number;
}

export interface OcrPageText {
  page: number;
  lines: OcrLineLayout[];
}

const RTL_LETTERS = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/gu;
const LTR_LETTERS = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/gu;

/** Majority-script direction of a line (digits and punctuation are neutral). */
export function isRtlText(text: string): boolean {
  const rtl = text.match(RTL_LETTERS)?.length ?? 0;
  const ltr = text.match(LTR_LETTERS)?.length ?? 0;
  return rtl > ltr;
}

/** True when a page's text layer holds (almost) nothing: the page is an image. */
export function hasTooLittleText(text: string): boolean {
  const meaningful = text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  return meaningful < OCR_MIN_TEXT_CHARS;
}

/** PDF.js text items -> one string (items without `str` are marked-content markers). */
export function textFromItems(items: ReadonlyArray<unknown>): string {
  return items
    .map((item) => (typeof item === "object" && item !== null && "str" in item && typeof item.str === "string" ? item.str : ""))
    .join(" ");
}

/** Render scale (relative to PDF points) that gives ~250 DPI within memory limits. */
export function ocrRenderScale(pageWidth: number, pageHeight: number): number {
  const long = Math.max(pageWidth, pageHeight);
  if (!(long > 0)) return 1;
  let scale = OCR_TARGET_DPI / 72;
  // Small pages (receipts, cropped scans) are enlarged so the glyphs stay legible…
  scale = Math.max(scale, OCR_MIN_LONG_SIDE / long);
  // …but the caps always win, so a huge poster cannot exhaust memory.
  scale = Math.min(scale, OCR_MAX_LONG_SIDE / long);
  const pixels = pageWidth * pageHeight * scale * scale;
  if (pixels > OCR_MAX_PIXELS) scale *= Math.sqrt(OCR_MAX_PIXELS / pixels);
  return scale;
}

/** Normalize pixel boxes to page fractions and tag each line's direction. */
export function layoutOcrLines(response: RecognizeTextResponse): OcrLineLayout[] {
  const { width, height } = response;
  if (!(width > 0) || !(height > 0)) return [];
  const unit = (value: number) => Math.min(1, Math.max(0, value));
  const lines: OcrLineLayout[] = [];
  for (const line of response.lines) {
    const left = unit(line.x0 / width);
    const top = unit(line.y0 / height);
    const right = unit(line.x1 / width);
    const bottom = unit(line.y1 / height);
    if (right <= left || bottom <= top || !line.text.trim()) continue;
    lines.push({
      text: line.text,
      left,
      top,
      width: right - left,
      height: bottom - top,
      rtl: isRtlText(line.text),
      confidence: line.confidence,
    });
  }
  return lines;
}

/** Plain text of a recognized page, one line per row (for search and Read aloud). */
export function ocrPageText(page: Pick<OcrPageText, "lines">): string {
  return page.lines.map((line) => line.text).join("\n");
}

/** Optional persistence so a scan is only ever recognized once per document and language set. */
export interface OcrPageStore {
  load(page: number): Promise<OcrPageText | undefined>;
  save(text: OcrPageText): Promise<void>;
}

export interface OcrControllerDeps {
  languages: OcrLanguages;
  /** Render one page to PNG bytes at OCR resolution. */
  renderPng(pageNumber: number): Promise<Uint8Array>;
  recognize(request: RecognizeTextRequest): Promise<RecognizeTextResponse>;
  store?: OcrPageStore;
}

export interface BulkOcrOptions {
  /** Cheap check run before recognizing: pages that already have text are skipped. */
  isScanned(pageNumber: number): Promise<boolean>;
  onProgress?(progress: { done: number; total: number; failed: number }): void;
  signal?: AbortSignal;
}

export interface BulkOcrResult {
  recognized: number;
  skipped: number;
  failed: number[];
  cancelled: boolean;
  /** True when the run stopped early because the engine kept failing. */
  aborted: boolean;
}

/**
 * Owns the recognized text of one document for one language set. Concurrent
 * requests for the same page share a single job, and results are cached, so
 * the page view, search, Read aloud and the bulk run never repeat work.
 */
export class PdfOcrController {
  readonly languages: OcrLanguages;
  private readonly pages = new Map<number, OcrPageText>();
  private readonly inflight = new Map<number, Promise<OcrPageText>>();

  constructor(private readonly deps: OcrControllerDeps) {
    this.languages = deps.languages;
  }

  cached(pageNumber: number): OcrPageText | undefined {
    return this.pages.get(pageNumber);
  }

  recognizePage(pageNumber: number): Promise<OcrPageText> {
    const hit = this.pages.get(pageNumber);
    if (hit) return Promise.resolve(hit);
    const running = this.inflight.get(pageNumber);
    if (running) return running;
    const job = this.run(pageNumber).finally(() => {
      this.inflight.delete(pageNumber);
    });
    this.inflight.set(pageNumber, job);
    return job;
  }

  /** Recognize the scanned pages among `pages`, one at a time, reporting progress. */
  async recognizePages(pages: readonly number[], options: BulkOcrOptions): Promise<BulkOcrResult> {
    const result: BulkOcrResult = { recognized: 0, skipped: 0, failed: [], cancelled: false, aborted: false };
    let done = 0;
    let consecutiveFailures = 0;
    const report = () => options.onProgress?.({ done, total: pages.length, failed: result.failed.length });
    report();
    for (const pageNumber of pages) {
      if (options.signal?.aborted) {
        result.cancelled = true;
        break;
      }
      if (this.pages.has(pageNumber) || !(await options.isScanned(pageNumber))) {
        result.skipped += 1;
      } else {
        try {
          await this.recognizePage(pageNumber);
          result.recognized += 1;
          consecutiveFailures = 0;
        } catch {
          result.failed.push(pageNumber);
          consecutiveFailures += 1;
        }
      }
      done += 1;
      report();
      if (consecutiveFailures >= OCR_MAX_CONSECUTIVE_FAILURES) {
        result.aborted = true;
        break;
      }
    }
    return result;
  }

  private async run(pageNumber: number): Promise<OcrPageText> {
    const stored = await this.deps.store?.load(pageNumber).catch(() => undefined);
    if (stored) {
      this.pages.set(pageNumber, stored);
      return stored;
    }
    const image = await this.deps.renderPng(pageNumber);
    const response = await this.deps.recognize({ image, languages: this.languages });
    const text: OcrPageText = { page: pageNumber, lines: layoutOcrLines(response) };
    this.pages.set(pageNumber, text);
    // Persisting is best effort: a full or unavailable store must never fail reading.
    void this.deps.store?.save(text).catch(() => undefined);
    return text;
  }
}

/** Render one page at OCR resolution and encode it as PNG (renderer/DOM only). */
export async function renderPageToPng(pdfDocument: PDFDocumentProxy, pageNumber: number): Promise<Uint8Array> {
  const page = await pdfDocument.getPage(pageNumber);
  const unit = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: ocrRenderScale(unit.width, unit.height) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Canvas rendering is not available.");
    await page.render({ canvas, canvasContext: context, viewport, background: "#ffffff" }).promise;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("The page could not be prepared for text recognition.");
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    // Release the (multi-megapixel) bitmap immediately instead of waiting for GC.
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }
}

/** Lay recognized lines into a page's text layer as invisible, selectable spans. */
export function renderOcrLines(layer: HTMLElement, lines: readonly OcrLineLayout[]): void {
  const layerWidth = layer.clientWidth;
  const layerHeight = layer.clientHeight;
  if (!layerWidth || !layerHeight) return;
  layer.querySelectorAll(".pdf-ocr-line").forEach((node) => node.remove());

  const spans = lines.map((line) => {
    const span = document.createElement("span");
    span.className = "pdf-ocr-line";
    span.textContent = line.text;
    span.dir = line.rtl ? "rtl" : "ltr";
    const heightPx = line.height * layerHeight;
    span.style.left = `${line.left * 100}%`;
    span.style.top = `${line.top * 100}%`;
    span.style.fontSize = `${Math.max(4, heightPx * 0.8)}px`;
    span.style.lineHeight = `${heightPx}px`;
    return { span, targetWidth: line.width * layerWidth };
  });
  spans.forEach(({ span }) => layer.appendChild(span));
  // Measure every line first, then write: one layout pass instead of one per line.
  const natural = spans.map(({ span }) => span.offsetWidth);
  spans.forEach(({ span, targetWidth }, index) => {
    const width = natural[index] ?? 0;
    // Stretch the invisible text to the scanned line's real width so selection
    // highlights and hover hit-testing line up with the visible glyphs.
    if (width > 0) span.style.transform = `scaleX(${Math.min(4, Math.max(0.25, targetWidth / width))})`;
  });
}

import type { PMNode } from "@kos/domain";

/** IPC contract between the renderer (UI) and the core process. Types only. */
export const IPC = {
  openNote: "kos:note:open",
  saveNote: "kos:note:save",
  savePdf: "kos:pdf:save",
  translateText: "kos:translation:translate",
  recognizeText: "kos:ocr:recognize",
  /** main -> renderer: save any pending edit now (window is closing). */
  flushRequest: "kos:flush:request",
  /** renderer -> main: the pending edit has been saved. */
  flushDone: "kos:flush:done",
} as const;

export interface NoteDto {
  id: string;
  title: string;
  doc: PMNode;
}

export interface SaveNoteRequest {
  id: string;
  title: string;
  doc: PMNode;
}

export interface SaveNoteResponse {
  /** False when the content was identical to the stored head. */
  changed: boolean;
}

export interface SavePdfRequest {
  fileName: string;
  data: Uint8Array;
}

export interface SavePdfResponse {
  saved: boolean;
}

export interface TranslateTextRequest {
  text: string;
  sourceLang: string;
  targetLang: string;
}

export interface TranslateTextResponse {
  translation: string;
  sourceLang: string;
  targetLang: string;
  transliteration?: string;
  dictionary?: Array<{ partOfSpeech: string; terms: string[] }>;
}

/** Language sets the bundled OCR engine can recognize. Persian is first-class. */
export const OCR_LANGUAGES = ["eng+fas", "eng", "fas"] as const;
export type OcrLanguages = (typeof OCR_LANGUAGES)[number];

export interface RecognizeTextRequest {
  /** One rendered page as PNG bytes. */
  image: Uint8Array;
  languages: OcrLanguages;
}

/** One recognized line of text; the box is in pixels of the submitted image. */
export interface RecognizedLine {
  text: string;
  /** Engine confidence, 0–100. */
  confidence: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface RecognizeTextResponse {
  /** Size of the submitted image, so boxes can be normalized by the caller. */
  width: number;
  height: number;
  lines: RecognizedLine[];
}

/** What the preload script exposes as `window.kos`. */
export interface KosBridge {
  openNote(): Promise<NoteDto>;
  saveNote(request: SaveNoteRequest): Promise<SaveNoteResponse>;
  savePdf(request: SavePdfRequest): Promise<SavePdfResponse>;
  translateText(request: TranslateTextRequest): Promise<TranslateTextResponse>;
  /** Local, offline OCR of one rendered PDF page (runs in the main process). */
  recognizeText(request: RecognizeTextRequest): Promise<RecognizeTextResponse>;
  /** Registers a handler for "save now"; returns an unsubscribe function. */
  onFlushRequest(handler: () => void): () => void;
  flushDone(): void;
}

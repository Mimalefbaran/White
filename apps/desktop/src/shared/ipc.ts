import type { PMNode } from "@kos/domain";

/** IPC contract between the renderer (UI) and the core process. Types only. */
export const IPC = {
  openNote: "kos:note:open",
  saveNote: "kos:note:save",
  savePdf: "kos:pdf:save",
  translateText: "kos:translation:translate",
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

/** What the preload script exposes as `window.kos`. */
export interface KosBridge {
  openNote(): Promise<NoteDto>;
  saveNote(request: SaveNoteRequest): Promise<SaveNoteResponse>;
  savePdf(request: SavePdfRequest): Promise<SavePdfResponse>;
  translateText(request: TranslateTextRequest): Promise<TranslateTextResponse>;
  /** Registers a handler for "save now"; returns an unsubscribe function. */
  onFlushRequest(handler: () => void): () => void;
  flushDone(): void;
}

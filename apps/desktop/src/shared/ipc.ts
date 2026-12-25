import type { NoteBanner, NotePageImage, PMNode } from "@kos/domain";

/** IPC contract between the renderer (UI) and the core process. Types only. */
export const IPC = {
  openNote: "kos:note:open",
  listNotes: "kos:note:list",
  saveNote: "kos:note:save",
  /** main -> renderer: save any pending edit now (window is closing). */
  flushRequest: "kos:flush:request",
  /** renderer -> main: the pending edit has been saved. */
  flushDone: "kos:flush:done",
} as const;

export interface NoteDto {
  id: string;
  title: string;
  doc: PMNode;
  images?: NotePageImage[];
  /** Legacy cover field returned only while old notes are being migrated. */
  banner?: NoteBanner;
}

/** Lightweight note records exposed to the cross-note image gallery. */
export interface GalleryNoteDto {
  id: string;
  title: string;
  images: NotePageImage[];
  /** Modified timestamp (Unix milliseconds) of the note's current version. */
  updatedAt: number;
  /** Legacy banner data is included until the renderer migration is persisted. */
  banner?: NoteBanner;
}

export interface SaveNoteRequest {
  id: string;
  title: string;
  doc: PMNode;
  images?: NotePageImage[];
  banner?: NoteBanner;
}

export interface SaveNoteResponse {
  /** False when the content was identical to the stored head. */
  changed: boolean;
}

/** What the preload script exposes as `window.kos`. */
export interface KosBridge {
  openNote(): Promise<NoteDto>;
  listNotes(): Promise<GalleryNoteDto[]>;
  saveNote(request: SaveNoteRequest): Promise<SaveNoteResponse>;
  /** Registers a handler for "save now"; returns an unsubscribe function. */
  onFlushRequest(handler: () => void): () => void;
  flushDone(): void;
}

import type { PMNode } from "@kos/domain";

/** IPC contract between the renderer (UI) and the core process. Types only. */
export const IPC = {
  openNote: "kos:note:open",
  saveNote: "kos:note:save",
  askAssistant: "kos:assistant:ask",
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

export interface AssistantHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AskAssistantRequest {
  noteId: string;
  question: string;
  history: AssistantHistoryMessage[];
  selectedText?: string;
}

export type AskAssistantResponse =
  | { ok: true; answer: string; model: string }
  | {
      ok: false;
      code: "configuration" | "authentication" | "unavailable" | "timeout" | "invalid_response";
      message: string;
    };

/** What the preload script exposes as window.kos. */
export interface KosBridge {
  openNote(): Promise<NoteDto>;
  saveNote(request: SaveNoteRequest): Promise<SaveNoteResponse>;
  askAssistant(request: AskAssistantRequest): Promise<AskAssistantResponse>;
  /** Registers a handler for "save now"; returns an unsubscribe function. */
  onFlushRequest(handler: () => void): () => void;
  flushDone(): void;
}

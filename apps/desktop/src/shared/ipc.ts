import type { NoteBanner, NotePageImage, PMNode } from "@kos/domain";

/** IPC contract between the renderer (UI) and the core process. */
export const IPC = {
  openNote: "kos:note:open",
  saveNote: "kos:note:save",
  paste: "kos:edit:paste",
  securityStatus: "kos:security:status",
  securitySetup: "kos:security:setup",
  securityUnlock: "kos:security:unlock",
  securityRecover: "kos:security:recover",
  securityFreshWorkspace: "kos:security:fresh-workspace",
  /** main -> renderer: save any pending edit now (closing). */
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

export type SecurityStatus =
  | { state: "setup-required"; hasExistingWorkspace: boolean }
  | { state: "locked"; hasExistingWorkspace: boolean }
  | { state: "unlocked"; hasExistingWorkspace: boolean }
  | { state: "damaged"; hasExistingWorkspace: boolean };

export interface SecuritySetupResponse {
  /** Displayed once so the user can store it away from this device. */
  recoveryKey: string;
}

/** What the preload script exposes as window.kos. */
export interface KosBridge {
  /** Pastes into the focused field. The renderer is never granted clipboard access. */
  paste(plainText: boolean): Promise<void>;
  openNote(): Promise<NoteDto>;
  saveNote(request: SaveNoteRequest): Promise<SaveNoteResponse>;
  security: {
    getStatus(): Promise<SecurityStatus>;
    setup(masterPassword: string): Promise<SecuritySetupResponse>;
    unlock(masterPassword: string): Promise<void>;
    recover(recoveryKey: string, newMasterPassword: string): Promise<void>;
    startFreshWorkspace(): Promise<void>;
  };
  /** Registers a handler for "save now"; returns an unsubscribe function. */
  onFlushRequest(handler: () => void): () => void;
  flushDone(): void;
}

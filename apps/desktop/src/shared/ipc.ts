import type { PMNode } from "@kos/domain";

/** IPC contract between the renderer (UI) and the core process. */
export const IPC = {
  openNote: "kos:note:open",
  saveNote: "kos:note:save",
  searchNotes: "kos:note:search",
  browserNavigate: "kos:browser:navigate",
  browserBack: "kos:browser:back",
  browserForward: "kos:browser:forward",
  browserReload: "kos:browser:reload",
  browserStop: "kos:browser:stop",
  browserSetBounds: "kos:browser:set-bounds",
  browserHide: "kos:browser:hide",
  browserGetState: "kos:browser:get-state",
  browserState: "kos:browser:state",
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
}

export interface SearchNoteDto {
  id: string;
  title: string;
  excerpt: string;
  matchCount: number;
  updatedHlc: string;
}

export interface BrowserBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BrowserState {
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  error: string | null;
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
  openNote(id?: string): Promise<NoteDto>;
  saveNote(request: SaveNoteRequest): Promise<SaveNoteResponse>;
  searchNotes(query: string): Promise<SearchNoteDto[]>;
  browser: {
    navigate(input: string): Promise<void>;
    back(): void;
    forward(): void;
    reload(): void;
    stop(): void;
    setBounds(bounds: BrowserBounds): void;
    hide(): void;
    getState(): Promise<BrowserState>;
    onStateChange(handler: (state: BrowserState) => void): () => void;
  };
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

import type { PMNode } from "@kos/domain";

/** IPC contract between the renderer (UI) and the core process. */
export const IPC = {
  openNote: "kos:note:open",
  saveNote: "kos:note:save",
  paste: "kos:edit:paste",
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
  securityContinueWithoutPassphrase: "kos:security:continue-without-passphrase",
  securitySetup: "kos:security:setup",
  securityRemovePassphrase: "kos:security:remove-passphrase",
  securityUnlock: "kos:security:unlock",
  securityRecover: "kos:security:recover",
  securityFreshWorkspace: "kos:security:fresh-workspace",
  securityLock: "kos:security:lock",
  securityLocked: "kos:security:locked",
  securityGetPreferences: "kos:security:get-preferences",
  securityUpdatePreferences: "kos:security:update-preferences",
  securityChangePassword: "kos:security:change-password",
  securityRotateRecoveryKey: "kos:security:rotate-recovery-key",
  securityCreateBackup: "kos:security:create-backup",
  securityRestoreBackup: "kos:security:restore-backup",
  workspaceReload: "kos:workspace:reload",
  /** main -> renderer: save any pending edit now (closing or locking). */
  flushRequest: "kos:flush:request",
  /** renderer -> main: the pending edit has been saved. */
  flushDone: "kos:flush:done",
  /** renderer -> main: saving the pending edit failed. */
  flushFailed: "kos:flush:failed",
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
  | { state: "unprotected"; hasExistingWorkspace: boolean }
  | { state: "setup-required"; hasExistingWorkspace: boolean }
  | { state: "locked"; hasExistingWorkspace: boolean }
  | { state: "unlocked"; hasExistingWorkspace: boolean }
  | { state: "damaged"; hasExistingWorkspace: boolean };

export interface SecuritySetupResponse {
  /** Displayed once so the user can store it away from this device. */
  recoveryKey: string;
}

export interface SecurityPreferences {
  /** Whether the workspace database and snapshots are encrypted behind a passphrase. */
  passphraseEnabled: boolean;
  /** 0 disables automatic locking. Supported non-zero values are 1, 5, 10, 15, and 30. */
  autoLockMinutes: number;
}

export type BackupCredentialType = "password" | "recovery";

export interface BackupCreateResponse {
  cancelled: boolean;
  fileName?: string;
}

export interface BackupRestoreResponse {
  cancelled: boolean;
  archivedWorkspace?: string;
}

/** What the preload script exposes as window.kos. */
export interface KosBridge {
  openNote(id?: string): Promise<NoteDto>;
  saveNote(request: SaveNoteRequest): Promise<SaveNoteResponse>;
  paste(plainText: boolean): Promise<void>;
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
    continueWithoutPassphrase(): Promise<void>;
    setup(masterPassword: string): Promise<SecuritySetupResponse>;
    removePassphrase(currentPassword: string): Promise<void>;
    unlock(masterPassword: string): Promise<void>;
    recover(recoveryKey: string, newMasterPassword: string): Promise<void>;
    startFreshWorkspace(): Promise<void>;
    lock(): Promise<void>;
    getPreferences(): Promise<SecurityPreferences>;
    updatePreferences(preferences: Pick<SecurityPreferences, "autoLockMinutes">): Promise<SecurityPreferences>;
    changeMasterPassword(currentPassword: string, newPassword: string): Promise<void>;
    rotateRecoveryKey(currentPassword: string): Promise<{ recoveryKey: string }>;
    createBackup(): Promise<BackupCreateResponse>;
    restoreBackup(credentialType: BackupCredentialType, credential: string): Promise<BackupRestoreResponse>;
    onLocked(handler: () => void): () => void;
    onWorkspaceReload(handler: () => void): () => void;
  };
  /** Registers a handler for "save now"; returns an unsubscribe function. */
  onFlushRequest(handler: () => void): () => void;
  flushDone(): void;
  flushFailed(message: string): void;
}

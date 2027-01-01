import type { NoteBanner, NotePageImage, PMNode } from "@kos/domain";

/** IPC contract between the renderer (UI) and the core process. */
export const IPC = {
  openNote: "kos:note:open",
  saveNote: "kos:note:save",
  searchNotes: "kos:note:search",
  paste: "kos:edit:paste",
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

export interface SearchNoteDto {
  id: string;
  title: string;
  excerpt: string;
  matchCount: number;
  updatedHlc: string;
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
  /** Pastes into the focused field. The renderer is never granted clipboard access. */
  paste(plainText: boolean): Promise<void>;
  openNote(id?: string): Promise<NoteDto>;
  saveNote(request: SaveNoteRequest): Promise<SaveNoteResponse>;
  searchNotes(query: string): Promise<SearchNoteDto[]>;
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

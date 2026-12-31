import type { NoteBanner, NotePageImage, PMNode } from "@kos/domain";

/** IPC contract between the renderer (UI) and the core process. */
export const IPC = {
  openNote: "kos:note:open",
  saveNote: "kos:note:save",
  calendarLoad: "kos:calendar:load",
  calendarSave: "kos:calendar:save",
  paste: "kos:edit:paste",
  securityStatus: "kos:security:status",
  securitySetup: "kos:security:setup",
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

export interface SaveNoteResponse {
  /** False when the content was identical to the stored head. */
  changed: boolean;
}

export type CalendarCategory = "study" | "work" | "game";
export type CalendarItemKind = "task" | "event";

export interface CalendarItem {
  id: string;
  date: string;
  endDate: string;
  time: string;
  title: string;
  category: CalendarCategory;
  allDay: boolean;
  kind: CalendarItemKind;
  completed: boolean;
  reminderAt: string | null;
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

export interface SecurityPreferences {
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
  openNote(): Promise<NoteDto>;
  saveNote(request: SaveNoteRequest): Promise<SaveNoteResponse>;
  /** Calendar data is stored inside the encrypted workspace database. */
  calendar: {
    load(): Promise<CalendarItem[]>;
    save(items: CalendarItem[]): Promise<void>;
  };
  security: {
    getStatus(): Promise<SecurityStatus>;
    setup(masterPassword: string): Promise<SecuritySetupResponse>;
    unlock(masterPassword: string): Promise<void>;
    recover(recoveryKey: string, newMasterPassword: string): Promise<void>;
    startFreshWorkspace(): Promise<void>;
    lock(): Promise<void>;
    getPreferences(): Promise<SecurityPreferences>;
    updatePreferences(preferences: SecurityPreferences): Promise<SecurityPreferences>;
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

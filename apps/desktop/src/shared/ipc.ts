import type { NoteBanner, NotePageImage, PMNode } from "@kos/domain";

/** IPC contract between the renderer (UI) and the core process. */
export const IPC = {
  openNote: "kos:note:open",
  createNote: "kos:note:create",
  listNotes: "kos:note:list",
  searchNotes: "kos:note:search",
  searchHistoryGet: "kos:search:history:get",
  searchHistorySave: "kos:search:history:save",
  saveNote: "kos:note:save",
  deleteNote: "kos:note:delete",
  listTrash: "kos:trash:list",
  restoreNote: "kos:trash:restore",
  replicationGetDiagnostics: "kos:replication:get-diagnostics",
  replicationRetryPending: "kos:replication:retry-pending",
  replicationReviewRejected: "kos:replication:review-rejected",
  replicationRecoverRejected: "kos:replication:recover-rejected",
  replicationResolveRecovery: "kos:replication:resolve-recovery",
  paste: "kos:edit:paste",
  openExternalUrl: "kos:external:open-url",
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

export interface SearchResultDto {
  itemId: string;
  versionId: string;
  updatedHlc: string;
  title: string;
  matchCount: number;
  snippet: string;
}

export interface NoteSummaryDto {
  id: string;
  title: string;
  updatedHlc: string;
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

export interface TrashNoteDto {
  id: string;
  title: string;
  deletedHlc: string;
}

export interface RecoveryParentCandidateDto {
  versionId: string;
  hlc: string;
}

export interface RejectedRemoteEventSummaryDto {
  eventId: string;
  eventType: string;
  hlc: string;
  reason: string;
  rejectedAt: string;
  review: {
    reviewedAt: string;
    reviewedByDeviceId: string;
    note: string | null;
  } | null;
  sourceVersion: {
    versionId: string;
    contentHash: string;
    title: string;
    preview: string;
  } | null;
  recoveries: Array<{
    recoveryEventId: string;
    versionId: string;
    parentVersionId: string;
    hlc: string;
    contentHash: string;
    title: string;
    preview: string;
    isCurrentHead: boolean;
    resolvesRecoveryEventId: string | null;
    resolutionNote: string | null;
    contentDiff: {
      addedWordCount: number;
      removedWordCount: number;
      addedPreview: string;
      removedPreview: string;
      titleChanged: boolean;
      isIdentical: boolean;
      truncated: boolean;
    } | null;
  }>;
  recoveryCandidates: RecoveryParentCandidateDto[];
}

export interface ReplicationDiagnosticsDto {
  pendingCount: number;
  rejected: RejectedRemoteEventSummaryDto[];
}

export interface ReplicationRetryResultDto {
  appended: number;
  duplicates: number;
  pending: number;
  rejected: number;
  rejectedDuplicates: number;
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
  /** Opens a validated external URL through the operating system. */
  openExternalUrl(url: string): Promise<boolean>;
  openNote(noteId?: string): Promise<NoteDto>;
  createNote(): Promise<NoteSummaryDto>;
  listNotes(): Promise<NoteSummaryDto[]>;
  searchNotes(query: string): Promise<SearchResultDto[]>;
  getRecentSearches(): Promise<string[]>;
  saveRecentSearches(queries: string[]): Promise<void>;
  saveNote(request: SaveNoteRequest): Promise<SaveNoteResponse>;
  deleteNote(noteId: string): Promise<boolean>;
  listTrash(): Promise<TrashNoteDto[]>;
  restoreNote(noteId: string): Promise<boolean>;
  replication: {
    getDiagnostics(): Promise<ReplicationDiagnosticsDto>;
    retryPending(): Promise<ReplicationRetryResultDto>;
    markRejectedReviewed(eventId: string, note?: string): Promise<void>;
    recoverRejectedVersion(
      sourceRejectedEventId: string,
      parentVersionId: string,
    ): Promise<{ recoveryEventId: string; versionId: string }>;
    resolveRecoveryBranch(
      sourceRejectedEventId: string,
      chosenRecoveryEventId: string,
      resolutionNote?: string,
    ): Promise<{ resolutionEventId: string; versionId: string }>;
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

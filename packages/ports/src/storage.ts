import type { DomainEvent, ItemKind, NoteImageMediaType, VersionState } from "@kos/domain";

/** An item row (the projection of its events). */
export interface ItemRecord {
  id: string;
  workspaceId: string;
  kind: ItemKind;
  headVersionId: string;
  createdHlc: string;
  lifecycleHlc: string;
  deletedHlc: string | null;
}

export type VersionRecord = VersionState;

export type StoredEvent = DomainEvent & { seq: number };

/** A single immutable raster payload addressed by the BLAKE3 hash of its bytes. */
export interface StoredBlob {
  mediaType: NoteImageMediaType;
  bytes: Uint8Array;
}

export interface CommitResult {
  appended: number;
  /** Events whose eventId was already in the log (ignored, idempotent). */
  duplicates: number;
}

/** Exact remote events already present in the committed event log. */
export interface StageRemoteEventsResult {
  committedDuplicates: number;
  /** Deliveries whose identical event was previously quarantined. */
  rejectedDuplicates: number;
}

/** A permanently unprojectable remote event retained for diagnostics. */
export interface RejectedRemoteEvent {
  event: DomainEvent;
  reason: string;
  rejectedAt: string;
}

/** Request to move a staged event from the inbox to the diagnostic quarantine. */
export interface PendingRemoteEventRejection {
  eventId: string;
  reason: string;
}

/** Immutable acknowledgement that an operator inspected a quarantined event. */
export interface RejectedRemoteEventReview {
  eventId: string;
  reviewedAt: string;
  reviewedByDeviceId: string;
  note: string | null;
}

/** Projection of an append-only corrective event linked to one quarantined source event. */
export interface RecoveredRemoteEvent {
  sourceRejectedEventId: string;
  recoveryEventId: string;
  itemId: string;
  sourceVersionId: string;
  versionId: string;
  parentVersionId: string;
  hlc: string;
  resolvesRecoveryEventId: string | null;
  resolutionNote: string | null;
}

/**
 * StoragePort: the system of record for source (S) and decisions (D).
 *
 * Contract (verified by `storageContract`, which every adapter must pass):
 *  - `commit` is atomic: either every event of the batch is appended and
 *    projected, or none is.
 *  - `commit` is idempotent by `eventId` only when the full canonical event
 *    is identical; reusing an identity for different content is rejected.
 *  - Versions are immutable; an item's head is the version with the greatest HLC.
 *  - Events are returned by `readEvents` in append order (`seq`).
 */
export interface StoragePort {
  readMeta(key: string): string | undefined;
  writeMeta(key: string, value: string): void;

  /** Store image bytes once; repeated identical content returns the same BLAKE3 key. */
  putBlob(bytes: Uint8Array, mediaType: NoteImageMediaType): string;
  /** Read an immutable blob by its 64-character lowercase BLAKE3 key. */
  getBlob(hash: string): StoredBlob | undefined;

  commit(events: readonly DomainEvent[]): CommitResult;

  /**
   * Persist validated remote events until their item/version prerequisites
   * exist. Exact deliveries already in the committed log are counted;
   * duplicates already in the inbox are silently retained.
   */
  stageRemoteEvents(events: readonly DomainEvent[]): StageRemoteEventsResult;
  /** Pending remote events ordered by HLC and event identity. */
  readPendingRemoteEvents(): DomainEvent[];
  /**
   * Atomically append/project these staged events and remove them from the
   * inbox. A failure leaves both the event log and inbox unchanged.
   */
  commitPendingEvents(events: readonly DomainEvent[]): CommitResult;
  /** Atomically preserve rejected payloads and remove them from the retryable inbox. */
  rejectPendingRemoteEvents(rejections: readonly PendingRemoteEventRejection[]): number;
  /** Rejected events remain available for inspection and are never silently discarded. */
  readRejectedRemoteEvents(): RejectedRemoteEvent[];
  /** Append a one-time, immutable operator review receipt for a quarantined event. */
  recordRejectedRemoteEventReview(eventId: string, reviewedByDeviceId: string, note?: string): void;
  /** Review receipts are ordered by their immutable recording time. */
  readRejectedRemoteEventReviews(): RejectedRemoteEventReview[];
  /** Look up an immutable committed event by its global event identity. */
  getEventById(eventId: string): DomainEvent | undefined;
  /** Look up a corrective projection by its global recovery-event identity. */
  getRecoveredRemoteEvent(recoveryEventId: string): RecoveredRemoteEvent | undefined;
  /** Corrective event projections for a quarantined source-event identity, ordered deterministically. */
  listRecoveredRemoteEvents(sourceRejectedEventId: string): RecoveredRemoteEvent[];

  readEvents(afterSeq: number, limit?: number): StoredEvent[];
  /** Highest HLC in the event log, retryable inbox or rejection log, used to seed the local clock. */
  maxHlc(): string | undefined;

  getItem(itemId: string): ItemRecord | undefined;
  getVersion(versionId: string): VersionRecord | undefined;
  /** Items ordered by createdHlc ascending. */
  listItems(): ItemRecord[];
  /** Versions of one item ordered by hlc ascending. */
  listVersions(itemId: string): VersionRecord[];

  close(): void;
}

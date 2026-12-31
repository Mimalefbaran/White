import {
  blake3BytesHex,
  blake3Hex,
  compareHlc,
  parseNoteBody,
  parseEvent,
  type DomainEvent,
  type NoteImageMediaType,
  type PMNode,
  type RawEvent,
} from "@kos/domain";
import type {
  CommitResult,
  PendingRemoteEventRejection,
  RejectedRemoteEvent,
  StoragePort,
} from "@kos/ports";
import type { ServiceContext } from "./context.js";
import type { SearchService } from "./search-service.js";

/**
 * A replication batch carries immutable event records and the image payloads
 * referenced by those records. A transport can encrypt/package this as one unit.
 */
export interface ReplicatedBlob {
  hash: string;
  mediaType: NoteImageMediaType;
  bytes: Uint8Array;
}

export interface ReplicationBatch {
  events: RawEvent[];
  blobs: ReplicatedBlob[];
}

export interface ReplicationApplyResult extends CommitResult {
  /** Validated events still waiting for an item or parent-version prerequisite. */
  pending: number;
  /** Events moved out of the retryable inbox because they can never be projected safely. */
  rejected: number;
  /** Redeliveries of events that were already quarantined. */
  rejectedDuplicates: number;
}

type DrainPendingResult = CommitResult & { rejected: number };

export interface RejectedRemoteEventReviewSummary {
  reviewedAt: string;
  reviewedByDeviceId: string;
  note: string | null;
}

export interface RejectedSourceVersionSummary {
  versionId: string;
  contentHash: string;
  title: string;
  preview: string;
}

export interface NoteContentDiffSummary {
  addedWordCount: number;
  removedWordCount: number;
  addedPreview: string;
  removedPreview: string;
  titleChanged: boolean;
  isIdentical: boolean;
  truncated: boolean;
}

export interface RecoveredRemoteEventSummary {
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
  contentDiff: NoteContentDiffSummary | null;
}

export interface RecoveryParentCandidate {
  versionId: string;
  hlc: string;
}

export interface RejectedRemoteEventSummary {
  eventId: string;
  eventType: DomainEvent["type"];
  hlc: string;
  reason: string;
  rejectedAt: string;
  review: RejectedRemoteEventReviewSummary | null;
  sourceVersion: RejectedSourceVersionSummary | null;
  recoveries: RecoveredRemoteEventSummary[];
  recoveryCandidates: RecoveryParentCandidate[];
}

export interface ReplicationDiagnostics {
  pendingCount: number;
  rejected: RejectedRemoteEventSummary[];
}

const BLOB_REFERENCE = /blob:([0-9a-f]{64})/g;
const BLOB_HASH = /^[0-9a-f]{64}$/;
const IMAGE_MEDIA_TYPES = new Set<NoteImageMediaType>(["image/webp", "image/png", "image/jpeg"]);

/**
 * Substrate for encrypted sync (Phase 4). No sync UI or transport exists yet;
 * this service exposes complete, transport-ready batches so replicas can
 * exchange note records and the image payloads required to render them.
 */
export class ReplicationService {
  constructor(private readonly ctx: ServiceContext, private readonly search: SearchService) {}

  /**
   * Exports transport-safe event envelopes after a local sequence cursor.
   * The SQLite sequence is adapter-local metadata and never crosses replicas.
   */
  exportEvents(afterSeq = 0, limit?: number): RawEvent[] {
    return this.ctx.storage.readEvents(afterSeq, limit)
      .map(({ seq: _seq, ...event }) => event);
  }

  /**
   * Exports events after a local sequence number and deduplicated image blobs
   * referenced by those versions. Missing/corrupt local blobs are omitted so
   * note events can still sync and render their per-image unavailable state.
   */
  exportBatch(afterSeq = 0, limit?: number): ReplicationBatch {
    const stored = this.ctx.storage.readEvents(afterSeq, limit);
    const events: RawEvent[] = stored.map(({ seq: _seq, ...event }) => event);
    const hashes = collectReferencedBlobHashes(stored);
    const blobs: ReplicatedBlob[] = [];
    for (const hash of hashes) {
      try {
        const blob = this.ctx.storage.getBlob(hash);
        if (blob) blobs.push({ hash, mediaType: blob.mediaType, bytes: blob.bytes });
      } catch {
        // An unavailable payload should not block other notes or images syncing.
      }
    }
    return { events, blobs };
  }

  /**
   * Installs referenced image payloads before applying their events. The hash
   * is verified before any event is committed, so a receiver never stores a
   * note version pointing at bytes that failed transport integrity validation.
   */
  applyRemoteBatch(batch: ReplicationBatch): ReplicationApplyResult {
    if (!batch || !Array.isArray(batch.events) || !Array.isArray(batch.blobs)) {
      throw new Error("Invalid replication batch");
    }
    const parsed = this.parseRemoteEvents(batch.events);
    const referencedHashes = collectReferencedBlobHashes(parsed);
    const blobsByHash = new Map<string, ReplicatedBlob>();

    for (const blob of batch.blobs) {
      if (
        !blob ||
        typeof blob.hash !== "string" ||
        !BLOB_HASH.test(blob.hash) ||
        !referencedHashes.has(blob.hash) ||
        !IMAGE_MEDIA_TYPES.has(blob.mediaType) ||
        !(blob.bytes instanceof Uint8Array) ||
        blake3BytesHex(blob.bytes) !== blob.hash
      ) {
        throw new Error("Invalid or unreferenced image blob in replication batch");
      }
      const previous = blobsByHash.get(blob.hash);
      if (previous && (
        previous.mediaType !== blob.mediaType ||
        blake3BytesHex(previous.bytes) !== blake3BytesHex(blob.bytes)
      )) {
        throw new Error("Conflicting image blob in replication batch: " + blob.hash);
      }
      blobsByHash.set(blob.hash, blob);
    }

    // Validate every incoming payload before writing any of them.
    for (const blob of blobsByHash.values()) {
      const storedHash = this.ctx.storage.putBlob(blob.bytes, blob.mediaType);
      if (storedHash !== blob.hash) {
        throw new Error("Image blob hash changed while importing: " + blob.hash);
      }
    }
    return this.acceptRemoteEvents(parsed);
  }

  private parseRemoteEvents(events: readonly RawEvent[]): DomainEvent[] {
    const parsed = events.map((raw) => {
      const event = parseEvent(raw);
      if (event.workspaceId !== this.ctx.workspaceId) {
        throw new Error("Refusing event from a different workspace");
      }
      return event;
    });

    // A transport may reorder records inside one batch. Projections enforce
    // causal prerequisites (for example, item.created before its versions),
    // so replay in the same total HLC order used by fold(). The event ID makes
    // equal-HLC ordering deterministic across replicas.
    return parsed.sort((a, b) =>
      compareHlc(a.hlc, b.hlc) || a.eventId.localeCompare(b.eventId),
    );
  }

  /**
   * Applies a batch received from another replica. Events are upcast and
   * validated, must belong to this workspace, and are applied idempotently.
   */
  applyRemote(events: readonly RawEvent[]): ReplicationApplyResult {
    return this.acceptRemoteEvents(this.parseRemoteEvents(events));
  }

  /** Retry the durable inbox, for example after startup or a repair operation. */
  retryPending(): ReplicationApplyResult {
    const result = this.drainPendingEvents();
    if (result.appended > 0) this.refreshSearchIndex();
    return {
      ...result,
      pending: this.ctx.storage.readPendingRemoteEvents().length,
      rejectedDuplicates: 0,
    };
  }

  /** Returns redacted event metadata and bounded note previews for branch comparison; full bodies and raw event payloads stay in the core. */
  getDiagnostics(): ReplicationDiagnostics {
    const reviews = new Map(
      this.ctx.storage.readRejectedRemoteEventReviews().map((review) => [review.eventId, review]),
    );
    return {
      pendingCount: this.ctx.storage.readPendingRemoteEvents().length,
      rejected: this.ctx.storage.readRejectedRemoteEvents().map(({ event, reason, rejectedAt }) => {
        const review = reviews.get(event.eventId);
        const recoveries = this.ctx.storage.listRecoveredRemoteEvents(event.eventId);
        const sourceVersionSummary = event.type === "item.version_added" &&
          blake3Hex(event.payload.version.bodyRef) === event.payload.version.contentHash
          ? summarizeNoteVersion(event.payload.version.bodyRef)
          : null;
        const sourceVersion = event.type === "item.version_added" && sourceVersionSummary
          ? {
            versionId: event.payload.version.versionId,
            contentHash: event.payload.version.contentHash,
            title: sourceVersionSummary.title,
            preview: sourceVersionSummary.preview,
          }
          : null;
        const itemId = event.type === "item.version_added" ? event.payload.itemId : undefined;
        const item = itemId ? this.ctx.storage.getItem(itemId) : undefined;
        const recoveryCandidates = item && item.kind === "note" &&
          item.workspaceId === event.workspaceId && !item.deletedHlc
          ? this.ctx.storage.listVersions(item.id).map(({ id, hlc }) => ({ versionId: id, hlc }))
          : [];
        return {
          eventId: event.eventId,
          eventType: event.type,
          hlc: event.hlc,
          reason,
          rejectedAt,
          review: review ? {
            reviewedAt: review.reviewedAt,
            reviewedByDeviceId: review.reviewedByDeviceId,
            note: review.note,
          } : null,
          sourceVersion,
          recoveries: recoveries.map((recovery) => {
            const version = this.ctx.storage.getVersion(recovery.versionId);
            const summary = version && blake3Hex(version.bodyRef) === version.contentHash
              ? summarizeNoteVersion(version.bodyRef)
              : null;
            return {
              recoveryEventId: recovery.recoveryEventId,
              versionId: recovery.versionId,
              parentVersionId: recovery.parentVersionId,
              hlc: recovery.hlc,
              contentHash: version?.contentHash ?? "",
              title: summary?.title ?? "Unavailable note content",
              preview: summary?.preview ?? "",
              isCurrentHead: item?.headVersionId === recovery.versionId,
              resolvesRecoveryEventId: recovery.resolvesRecoveryEventId,
              resolutionNote: recovery.resolutionNote,
              contentDiff: sourceVersionSummary && summary
                ? compareNoteContent(sourceVersionSummary, summary)
                : null,
            };
          }),
          recoveryCandidates: recoveries.length > 0 ? [] : recoveryCandidates,
        };
      }),
    };
  }

  /** Record a one-time operator acknowledgement; never changes or replays the event. */
  markRejectedReviewed(eventId: string, note?: string): void {
    if (typeof eventId !== "string" || eventId.trim().length === 0 || eventId.length > 128) {
      throw new Error("Invalid rejected event id");
    }
    const normalizedNote = note?.trim();
    if (normalizedNote && normalizedNote.length > 512) {
      throw new Error("A review note must not exceed 512 characters");
    }
    this.ctx.storage.recordRejectedRemoteEventReview(
      eventId,
      this.ctx.deviceId,
      normalizedNote || undefined,
    );
  }

  /**
   * Creates a new immutable version based on a quarantined edit, attached to
   * an existing valid parent. The rejected source event is never rewritten,
   * committed, or replayed; the correction is a separate replicated event.
   */
  recoverRejectedVersion(sourceRejectedEventId: string, parentVersionId: string): DomainEvent {
    if (!sourceRejectedEventId || sourceRejectedEventId.length > 128) {
      throw new Error("Invalid rejected event id");
    }
    if (!parentVersionId || parentVersionId.length > 128) {
      throw new Error("Invalid recovery parent version id");
    }
    const previousRecoveries = this.ctx.storage.listRecoveredRemoteEvents(sourceRejectedEventId);
    if (previousRecoveries.length > 0) {
      throw new Error("Rejected event already has a corrective version on this device");
    }
    const rejected = this.ctx.storage.readRejectedRemoteEvents()
      .find((entry) => entry.event.eventId === sourceRejectedEventId);
    if (!rejected) throw new Error("Rejected remote event not found");
    if (rejected.event.type !== "item.version_added") {
      throw new Error("Only quarantined note edits can be recovered as a new version");
    }

    const source = rejected.event;
    const item = this.ctx.storage.getItem(source.payload.itemId);
    if (!item || item.workspaceId !== source.workspaceId || item.workspaceId !== this.ctx.workspaceId) {
      throw new Error("The source note is not available in this workspace");
    }
    if (item.kind !== "note" || item.deletedHlc) {
      throw new Error("Recovery requires an active note");
    }
    const parent = this.ctx.storage.getVersion(parentVersionId);
    if (!parent || parent.itemId !== item.id || parent.workspaceId !== item.workspaceId) {
      throw new Error("Choose an existing version of the same note as the recovery parent");
    }

    // Parse and hash-check the retained content before giving it a new identity.
    parseNoteBody(source.payload.version.bodyRef);
    if (blake3Hex(source.payload.version.bodyRef) !== source.payload.version.contentHash) {
      throw new Error("The quarantined version content hash does not match its retained body");
    }

    const event: DomainEvent = {
      eventId: this.ctx.ids.newId(),
      workspaceId: this.ctx.workspaceId,
      deviceId: this.ctx.deviceId,
      hlc: this.ctx.hlc.tick(),
      actor: "user",
      type: "item.version_recovered",
      schemaVersion: 1,
      payload: {
        itemId: item.id,
        sourceRejectedEventId: source.eventId,
        sourceVersionId: source.payload.version.versionId,
        version: {
          ...source.payload.version,
          versionId: this.ctx.ids.newId(),
          parentVersionId,
        },
      },
    };
    this.ctx.storage.commit([event]);
    this.refreshSearchNote(item.id);
    return event;
  }

  /**
   * Resolves a recovered branch by appending a fresh child version that
   * preserves the selected branch's content. Existing branches remain intact.
   */
  resolveRecoveryBranch(sourceRejectedEventId: string, chosenRecoveryEventId: string, resolutionNote?: string): DomainEvent {
    if (!sourceRejectedEventId || sourceRejectedEventId.length > 128) {
      throw new Error("Invalid rejected event id");
    }
    if (!chosenRecoveryEventId || chosenRecoveryEventId.length > 128) {
      throw new Error("Invalid recovery event id");
    }
    if (resolutionNote !== undefined && (typeof resolutionNote !== "string" || resolutionNote.length > 512)) {
      throw new Error("A reconciliation note must not exceed 512 characters");
    }
    const normalizedResolutionNote = resolutionNote?.trim();

    const source = this.ctx.storage.readRejectedRemoteEvents()
      .find((entry) => entry.event.eventId === sourceRejectedEventId)?.event;
    if (!source || source.type !== "item.version_added") {
      throw new Error("A quarantined note edit is required to resolve recovery branches");
    }
    const recoveries = this.ctx.storage.listRecoveredRemoteEvents(sourceRejectedEventId);
    const chosen = recoveries.find((entry) => entry.recoveryEventId === chosenRecoveryEventId);
    if (!chosen) throw new Error("The selected recovery branch does not belong to this rejected event");
    if (chosen.resolvesRecoveryEventId !== null) {
      throw new Error("Choose an original recovery branch, not a reconciliation version");
    }
    if (recoveries.some((entry) => entry.resolvesRecoveryEventId === chosenRecoveryEventId)) {
      throw new Error("The selected recovery branch already has a reconciliation version");
    }

    const item = this.ctx.storage.getItem(chosen.itemId);
    const chosenVersion = this.ctx.storage.getVersion(chosen.versionId);
    if (!item || item.workspaceId !== this.ctx.workspaceId || item.kind !== "note" || item.deletedHlc) {
      throw new Error("Recovery comparison requires an active note in this workspace");
    }
    if (!chosenVersion || chosenVersion.itemId !== item.id || chosenVersion.workspaceId !== item.workspaceId) {
      throw new Error("The selected recovery version is no longer available");
    }
    parseNoteBody(chosenVersion.bodyRef);
    if (blake3Hex(chosenVersion.bodyRef) !== chosenVersion.contentHash) {
      throw new Error("The selected recovery content hash does not match its retained body");
    }

    const event: DomainEvent = {
      eventId: this.ctx.ids.newId(),
      workspaceId: this.ctx.workspaceId,
      deviceId: this.ctx.deviceId,
      hlc: this.ctx.hlc.tick(),
      actor: "user",
      type: "item.version_recovered",
      schemaVersion: 1,
      payload: {
        itemId: item.id,
        sourceRejectedEventId,
        sourceVersionId: chosen.sourceVersionId,
        resolvesRecoveryEventId: chosenRecoveryEventId,
        ...(normalizedResolutionNote ? { resolutionNote: normalizedResolutionNote } : {}),
        version: {
          versionId: this.ctx.ids.newId(),
          contentHash: chosenVersion.contentHash,
          bodyRef: chosenVersion.bodyRef,
          parentVersionId: chosenVersion.id,
        },
      },
    };
    this.ctx.storage.commit([event]);
    this.refreshSearchNote(item.id);
    return event;
  }

  /** Returns preserved full records to trusted core-level repair and test code only. */
  listRejected(): RejectedRemoteEvent[] {
    return this.ctx.storage.readRejectedRemoteEvents();
  }

  private acceptRemoteEvents(events: readonly DomainEvent[]): ReplicationApplyResult {
    const staged = this.ctx.storage.stageRemoteEvents(events);
    for (const event of events) this.ctx.hlc.observe(event.hlc);
    const result = this.drainPendingEvents();
    if (result.appended > 0) this.refreshSearchIndex();
    return {
      appended: result.appended,
      duplicates: staged.committedDuplicates + result.duplicates,
      pending: this.ctx.storage.readPendingRemoteEvents().length,
      rejected: result.rejected,
      rejectedDuplicates: staged.rejectedDuplicates,
    };
  }

  private refreshSearchIndex(): void {
    try { this.search.rebuild(); }
    catch (error) { console.warn("[search] Replication committed but the derived index could not be rebuilt:", error); }
  }

  private refreshSearchNote(itemId: string): void {
    try { this.search.syncNote(itemId); }
    catch (error) { console.warn("[search] Replication committed but a note index could not be refreshed:", itemId, error); }
  }

  private drainPendingEvents(): DrainPendingResult {
    let appended = 0;
    let duplicates = 0;
    let rejected = 0;

    for (;;) {
      const pending = this.ctx.storage.readPendingRemoteEvents();
      if (pending.length === 0) break;

      const permanentFailures = findPermanentPendingFailures(pending, this.ctx.storage);
      if (permanentFailures.length > 0) {
        rejected += this.ctx.storage.rejectPendingRemoteEvents(permanentFailures);
        continue;
      }

      const availableItems = new Set(this.ctx.storage.listItems().map((item) => item.id));
      const availableVersions = new Set<string>();
      const availableRecoveries = new Map<string, Set<string>>();

      // Parent versions already committed on this replica are immediately
      // eligible dependencies. Pending creates/versions are added as the
      // topological scan makes progress.
      for (const event of pending) {
        if (event.type === "item.version_added" || event.type === "item.version_recovered") {
          const parentId = event.payload.version.parentVersionId;
          if (parentId && this.ctx.storage.getVersion(parentId)) availableVersions.add(parentId);
          if (event.type === "item.version_recovered") {
            const known = availableRecoveries.get(event.payload.sourceRejectedEventId) ?? new Set<string>();
            for (const recovery of this.ctx.storage.listRecoveredRemoteEvents(event.payload.sourceRejectedEventId)) {
              known.add(recovery.recoveryEventId);
            }
            availableRecoveries.set(event.payload.sourceRejectedEventId, known);
          }
        } else if (event.type === "item.created") {
          const versionId = event.payload.version.versionId;
          if (this.ctx.storage.getVersion(versionId)) availableVersions.add(versionId);
        }
      }

      const remaining = [...pending];
      const ready: DomainEvent[] = [];
      let progressed = true;
      while (progressed) {
        progressed = false;
        for (let index = 0; index < remaining.length;) {
          const event = remaining[index]!;
          let canApply = false;

          switch (event.type) {
            case "item.created": {
              const { itemId, version } = event.payload;
              if (availableItems.has(itemId)) {
                throw new Error(`Conflicting pending item.created for existing item ${itemId}`);
              }
              canApply = true;
              availableItems.add(itemId);
              availableVersions.add(version.versionId);
              break;
            }
            case "item.version_added":
            case "item.version_recovered": {
              const { itemId, version } = event.payload;
              const recoveryDependencyReady = event.type !== "item.version_recovered" ||
                !event.payload.resolvesRecoveryEventId ||
                availableRecoveries.get(event.payload.sourceRejectedEventId)?.has(event.payload.resolvesRecoveryEventId) === true;
              canApply = availableItems.has(itemId) && recoveryDependencyReady &&
                version.parentVersionId !== null && availableVersions.has(version.parentVersionId);
              if (canApply) {
                availableVersions.add(version.versionId);
                if (event.type === "item.version_recovered") {
                  const known = availableRecoveries.get(event.payload.sourceRejectedEventId) ?? new Set<string>();
                  known.add(event.eventId);
                  availableRecoveries.set(event.payload.sourceRejectedEventId, known);
                }
              }
              break;
            }
            case "item.deleted":
            case "item.restored":
              canApply = availableItems.has(event.payload.itemId);
              break;
          }

          if (canApply) {
            ready.push(event);
            remaining.splice(index, 1);
            progressed = true;
          } else {
            index += 1;
          }
        }
      }

      if (ready.length === 0) break;
      // Keep the topological order produced by the dependency scan. Sorting
      // this list again by HLC could move a parent behind its child when clocks
      // are malformed or imported from a divergent source.
      const result = this.ctx.storage.commitPendingEvents(ready);
      appended += result.appended;
      duplicates += result.duplicates;
    }

    return { appended, duplicates, rejected };
  }
}

function findPermanentPendingFailures(
  pending: readonly DomainEvent[],
  storage: StoragePort,
): PendingRemoteEventRejection[] {
  const rejected = new Map<string, string>();
  const reject = (event: DomainEvent, reason: string) => {
    if (!rejected.has(event.eventId)) rejected.set(event.eventId, reason);
  };
  const createsByItem = new Map<string, DomainEvent[]>();
  const producersByVersion = new Map<string, DomainEvent[]>();
  const quarantinedVersionIds = new Set<string>();
  const quarantinedItemIds = new Set<string>();
  const pendingByEventId = new Map(pending.map((event) => [event.eventId, event] as const));
  const previouslyRejectedEvents = storage.readRejectedRemoteEvents();
  const previouslyRejectedEventIds = new Set(
    previouslyRejectedEvents.map((entry) => entry.event.eventId),
  );

  for (const previous of previouslyRejectedEvents) {
    const rejectedEvent = previous.event;
    if (rejectedEvent.type === "item.created") {
      quarantinedVersionIds.add(rejectedEvent.payload.version.versionId);
      if (!storage.getItem(rejectedEvent.payload.itemId) &&
          /conflicting create events|multiple pending item\.created events/.test(previous.reason)) {
        quarantinedItemIds.add(rejectedEvent.payload.itemId);
      }
    } else if (rejectedEvent.type === "item.version_added" || rejectedEvent.type === "item.version_recovered") {
      quarantinedVersionIds.add(rejectedEvent.payload.version.versionId);
    }
  }

  for (const event of pending) {
    if (event.type === "item.created" || event.type === "item.version_added" || event.type === "item.version_recovered") {
      const version = event.payload.version;
      const producers = producersByVersion.get(version.versionId) ?? [];
      producers.push(event);
      producersByVersion.set(version.versionId, producers);
    }
    if (event.type === "item.created") {
      const creates = createsByItem.get(event.payload.itemId) ?? [];
      creates.push(event);
      createsByItem.set(event.payload.itemId, creates);
      if (storage.getItem(event.payload.itemId)) {
        reject(event, `item.created reuses an existing itemId: ${event.payload.itemId}`);
      }
      if (storage.getVersion(event.payload.version.versionId) ||
          quarantinedVersionIds.has(event.payload.version.versionId)) {
        reject(event, `root versionId is already committed or quarantined: ${event.payload.version.versionId}`);
      }
      if (quarantinedItemIds.has(event.payload.itemId)) {
        reject(event, `itemId ${event.payload.itemId} was previously quarantined after conflicting creates`);
      }
      if (event.payload.version.parentVersionId !== null) {
        reject(event, "item.created must establish a root version without a parent");
      }
    } else if (event.type === "item.version_added" || event.type === "item.version_recovered") {
      const { itemId, version } = event.payload;
      if (event.type === "item.version_recovered" && event.payload.resolvesRecoveryEventId) {
        const dependencyId = event.payload.resolvesRecoveryEventId;
        const projected = storage.getRecoveredRemoteEvent(dependencyId);
        const dependencyEvent = pendingByEventId.get(dependencyId) ?? storage.getEventById(dependencyId);
        const rejectedDependency = previouslyRejectedEventIds.has(dependencyId);
        let targetVersionId: string | undefined;
        let targetSourceVersionId: string | undefined;
        let targetSourceRejectedEventId: string | undefined;
        let targetItemId: string | undefined;
        let targetIsOriginal = false;
        if (projected) {
          targetVersionId = projected.versionId;
          targetSourceVersionId = projected.sourceVersionId;
          targetSourceRejectedEventId = projected.sourceRejectedEventId;
          targetItemId = projected.itemId;
          targetIsOriginal = projected.resolvesRecoveryEventId === null;
        } else if (dependencyEvent) {
          if (dependencyEvent.type === "item.version_recovered") {
            targetVersionId = dependencyEvent.payload.version.versionId;
            targetSourceVersionId = dependencyEvent.payload.sourceVersionId;
            targetSourceRejectedEventId = dependencyEvent.payload.sourceRejectedEventId;
            targetItemId = dependencyEvent.payload.itemId;
            targetIsOriginal = dependencyEvent.payload.resolvesRecoveryEventId === undefined;
          }
        }
        if (rejectedDependency) {
          reject(event, "reconciliation target was quarantined and cannot be used as a recovery branch");
        } else if (dependencyEvent && !targetVersionId) {
          reject(event, "reconciliation dependency is not a recovery event");
        } else if (targetVersionId) {
          if (!targetIsOriginal ||
              targetSourceRejectedEventId !== event.payload.sourceRejectedEventId ||
              targetSourceVersionId !== event.payload.sourceVersionId ||
              targetItemId !== itemId) {
            reject(event, "reconciliation target must be an original recovery branch for the same source event, source version and item");
          } else if (version.parentVersionId !== targetVersionId) {
            reject(event, "reconciliation version must be a direct child of its selected recovery branch");
          }
        }
        if (dependencyId === event.eventId) {
          reject(event, "reconciliation event cannot reference itself");
        }
      }
      if (storage.getVersion(version.versionId) || quarantinedVersionIds.has(version.versionId)) {
        reject(event, `versionId is already committed or quarantined: ${version.versionId}`);
      }
      if (quarantinedItemIds.has(itemId)) {
        reject(event, `itemId ${itemId} was previously quarantined after conflicting creates`);
      }
      if (version.parentVersionId && quarantinedVersionIds.has(version.parentVersionId)) {
        reject(event, `parent version ${version.parentVersionId} was previously quarantined`);
      }
      if (version.parentVersionId === null) {
        reject(event, `${event.type} must reference a parent version`);
      } else {
        const parent = storage.getVersion(version.parentVersionId);
        if (parent && (parent.itemId !== itemId || parent.workspaceId !== event.workspaceId)) {
          reject(event, `version parent belongs to a different item: ${version.parentVersionId}`);
        }
      }
    } else {
      const item = storage.getItem(event.payload.itemId);
      if (!item && quarantinedItemIds.has(event.payload.itemId)) {
        reject(event, `itemId ${event.payload.itemId} was previously quarantined after conflicting creates`);
      }
      if (item && item.workspaceId !== event.workspaceId) {
        reject(event, `${event.type} targets an item in another workspace`);
      }
    }
  }

  const ambiguousItemIds = new Set<string>();
  for (const [itemId, creates] of createsByItem) {
    if (creates.length > 1) {
      ambiguousItemIds.add(itemId);
      for (const event of creates) {
        reject(event, `multiple pending item.created events claim itemId ${itemId}`);
      }
    }
  }

  for (const [versionId, producers] of producersByVersion) {
    if (producers.length > 1) {
      for (const event of producers) {
        reject(event, `multiple pending events claim versionId ${versionId}`);
      }
    }
  }

  // A parent may arrive in a later delivery, so an absent external dependency
  // remains pending. A closed cycle entirely inside this inbox is different:
  // no member can ever be the root required to release the others.
  const uniqueProducer = new Map<string, DomainEvent>();
  for (const [versionId, producers] of producersByVersion) {
    if (producers.length === 1 && !rejected.has(producers[0]!.eventId)) {
      uniqueProducer.set(versionId, producers[0]!);
    }
  }
  const visited = new Set<string>();
  for (const start of uniqueProducer.keys()) {
    if (visited.has(start)) continue;
    const path: string[] = [];
    const position = new Map<string, number>();
    let current: string | undefined = start;
    while (current && uniqueProducer.has(current) && !visited.has(current)) {
      const cycleStart = position.get(current);
      if (cycleStart !== undefined) {
        for (const versionId of path.slice(cycleStart)) {
          const cycleEvent: DomainEvent = uniqueProducer.get(versionId)!;
          reject(cycleEvent, `causal parent cycle includes versionId ${versionId}`);
        }
        break;
      }
      position.set(current, path.length);
      path.push(current);
      const producer: DomainEvent = uniqueProducer.get(current)!;
      current = producer.type === "item.version_added" || producer.type === "item.version_recovered"
        ? producer.payload.version.parentVersionId ?? undefined
        : undefined;
    }
    for (const versionId of path) visited.add(versionId);
  }

  // Dependants of a quarantined producer cannot become valid through a later
  // retry: version identities are immutable and the rejected payload is kept.
  let changed = true;
  while (changed) {
    changed = false;
    for (const event of pending) {
      if ((event.type !== "item.version_added" && event.type !== "item.version_recovered") || rejected.has(event.eventId)) continue;
      const parentId = event.payload.version.parentVersionId;
      if (parentId) {
        const parentProducer = producersByVersion.get(parentId);
        if (parentProducer?.some((producer) => rejected.has(producer.eventId))) {
          reject(event, `parent version ${parentId} was quarantined`);
          changed = true;
        }
      }
      if (ambiguousItemIds.has(event.payload.itemId)) {
        reject(event, `itemId ${event.payload.itemId} has conflicting create events`);
        changed = true;
      }
    }
    for (const event of pending) {
      if (event.type !== "item.deleted" && event.type !== "item.restored") continue;
      if (rejected.has(event.eventId) || !ambiguousItemIds.has(event.payload.itemId)) continue;
      reject(event, `itemId ${event.payload.itemId} has conflicting create events`);
      changed = true;
    }
  }

  return [...rejected].map(([eventId, reason]) => ({ eventId, reason }));
}

interface NoteVersionTextSummary {
  title: string;
  preview: string;
  comparisonText: string;
  textTruncated: boolean;
}

const MAX_NOTE_COMPARISON_CHARS = 12_000;
const MAX_NOTE_COMPARISON_WORDS = 400;
const MAX_DIFF_PREVIEW_CHARS = 240;

function summarizeNoteVersion(bodyRef: string): NoteVersionTextSummary | null {
  try {
    const body = parseNoteBody(bodyRef);
    const parts: string[] = [];
    let charsWritten = 0;
    let textTruncated = false;
    const visit = (node: PMNode): void => {
      if (textTruncated) return;
      if (typeof node.text === "string" && node.text.length > 0) {
        const raw = node.text.slice(0, MAX_NOTE_COMPARISON_CHARS + 1);
        const normalized = raw.replace(/\s+/gu, " ").trim();
        if (raw.length < node.text.length) textTruncated = true;
        if (normalized) {
          const fragment = (charsWritten > 0 ? " " : "") + normalized;
          const remaining = MAX_NOTE_COMPARISON_CHARS - charsWritten;
          if (fragment.length > remaining) {
            parts.push(fragment.slice(0, Math.max(0, remaining)));
            charsWritten = MAX_NOTE_COMPARISON_CHARS;
            textTruncated = true;
          } else {
            parts.push(fragment);
            charsWritten += fragment.length;
          }
        }
      }
      for (const child of node.content ?? []) {
        if (textTruncated) break;
        visit(child);
      }
    };
    visit(body.doc);
    const comparisonText = parts.join("");
    return {
      title: body.title,
      preview: comparisonText.slice(0, 360),
      comparisonText,
      textTruncated,
    };
  } catch {
    return null;
  }
}

function compareNoteContent(
  source: NoteVersionTextSummary,
  target: NoteVersionTextSummary,
): NoteContentDiffSummary {
  const exactlyIdentical = !source.textTruncated && !target.textTruncated &&
    source.title === target.title && source.comparisonText === target.comparisonText;
  if (exactlyIdentical) {
    return {
      addedWordCount: 0,
      removedWordCount: 0,
      addedPreview: "",
      removedPreview: "",
      titleChanged: false,
      isIdentical: true,
      truncated: false,
    };
  }

  const sourceWords = source.comparisonText.match(/\S+/gu) ?? [];
  const targetWords = target.comparisonText.match(/\S+/gu) ?? [];
  const left = sourceWords.slice(0, MAX_NOTE_COMPARISON_WORDS);
  const right = targetWords.slice(0, MAX_NOTE_COMPARISON_WORDS);
  const rows = Array.from({ length: left.length + 1 }, () => new Uint16Array(right.length + 1));

  // A bounded LCS table gives stable word-level insertions/removals without
  // allowing large notes to create unbounded CPU or memory work in diagnostics.
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      rows[i]![j] = left[i] === right[j]
        ? 1 + rows[i + 1]![j + 1]!
        : Math.max(rows[i + 1]![j]!, rows[i]![j + 1]!);
    }
  }

  const removed: string[] = [];
  const added: string[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      i += 1;
      j += 1;
    } else if (rows[i + 1]![j]! >= rows[i]![j + 1]!) {
      removed.push(left[i]!);
      i += 1;
    } else {
      added.push(right[j]!);
      j += 1;
    }
  }
  while (i < left.length) removed.push(left[i++]!);
  while (j < right.length) added.push(right[j++]!);

  const addedText = added.join(" ");
  const removedText = removed.join(" ");
  const truncated = source.textTruncated || target.textTruncated ||
    sourceWords.length > MAX_NOTE_COMPARISON_WORDS ||
    targetWords.length > MAX_NOTE_COMPARISON_WORDS ||
    addedText.length > MAX_DIFF_PREVIEW_CHARS ||
    removedText.length > MAX_DIFF_PREVIEW_CHARS;

  return {
    addedWordCount: added.length,
    removedWordCount: removed.length,
    addedPreview: addedText.slice(0, MAX_DIFF_PREVIEW_CHARS),
    removedPreview: removedText.slice(0, MAX_DIFF_PREVIEW_CHARS),
    titleChanged: source.title !== target.title,
    isIdentical: false,
    truncated,
  };
}

function collectReferencedBlobHashes(events: readonly DomainEvent[]): Set<string> {
  const hashes = new Set<string>();
  for (const event of events) {
    if (event.type !== "item.created" && event.type !== "item.version_added" && event.type !== "item.version_recovered") continue;
    const bodyRef = event.payload.version.bodyRef;
    for (const match of bodyRef.matchAll(BLOB_REFERENCE)) {
      hashes.add(match[1] as string);
    }
  }
  return hashes;
}

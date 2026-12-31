import {
  blake3BytesHex,
  compareHlc,
  parseEvent,
  type DomainEvent,
  type NoteImageMediaType,
  type RawEvent,
} from "@kos/domain";
import type { CommitResult } from "@kos/ports";
import type { ServiceContext } from "./context.js";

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
  constructor(private readonly ctx: ServiceContext) {}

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
    return { ...result, pending: this.ctx.storage.readPendingRemoteEvents().length };
  }

  private acceptRemoteEvents(events: readonly DomainEvent[]): ReplicationApplyResult {
    const staged = this.ctx.storage.stageRemoteEvents(events);
    for (const event of events) this.ctx.hlc.observe(event.hlc);
    const result = this.drainPendingEvents();
    return {
      appended: result.appended,
      duplicates: staged.committedDuplicates + result.duplicates,
      pending: this.ctx.storage.readPendingRemoteEvents().length,
    };
  }

  private drainPendingEvents(): CommitResult {
    let appended = 0;
    let duplicates = 0;

    for (;;) {
      const pending = this.ctx.storage.readPendingRemoteEvents();
      if (pending.length === 0) break;

      const availableItems = new Set(this.ctx.storage.listItems().map((item) => item.id));
      const availableVersions = new Set<string>();

      // Parent versions already committed on this replica are immediately
      // eligible dependencies. Pending creates/versions are added as the
      // topological scan makes progress.
      for (const event of pending) {
        if (event.type === "item.version_added") {
          const parentId = event.payload.version.parentVersionId;
          if (parentId && this.ctx.storage.getVersion(parentId)) availableVersions.add(parentId);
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
            case "item.version_added": {
              const { itemId, version } = event.payload;
              canApply = availableItems.has(itemId) &&
                (version.parentVersionId === null || availableVersions.has(version.parentVersionId));
              if (canApply) availableVersions.add(version.versionId);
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
      // Preserve deterministic HLC ordering for independent events. Causal
      // dependencies are already placed before their dependants by the scan.
      ready.sort((a, b) => compareHlc(a.hlc, b.hlc) || a.eventId.localeCompare(b.eventId));
      const result = this.ctx.storage.commitPendingEvents(ready);
      appended += result.appended;
      duplicates += result.duplicates;
    }

    return { appended, duplicates };
  }
}

function collectReferencedBlobHashes(events: readonly DomainEvent[]): Set<string> {
  const hashes = new Set<string>();
  for (const event of events) {
    if (event.type !== "item.created" && event.type !== "item.version_added") continue;
    const bodyRef = event.payload.version.bodyRef;
    for (const match of bodyRef.matchAll(BLOB_REFERENCE)) {
      hashes.add(match[1] as string);
    }
  }
  return hashes;
}

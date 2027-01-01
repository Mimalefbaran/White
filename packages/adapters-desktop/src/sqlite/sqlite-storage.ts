import { chmodSync, copyFileSync } from "node:fs";
import Database from "better-sqlite3-multiple-ciphers";
import { dirname, join } from "node:path";
import { ContentAddressedBlobStore, type BlobPruneFileStats } from "./blob-store.js";
import {
  canonicalEventJson,
  canonicalJson,
  compareHlc,
  parseEvent,
  type DomainEvent,
  type NoteImageMediaType,
  type RawEvent,
  type VersionPayload,
} from "@kos/domain";
import { buildFtsMatchQuery, normalizeSearchText } from "@kos/domain/search";
import type {
  CommitResult,
  ItemRecord,
  PendingRemoteEventRejection,
  RejectedRemoteEvent,
  RejectedRemoteEventReview,
  RecoveredRemoteEvent,
  StageRemoteEventsResult,
  StoragePort,
  StoredEvent,
  VersionRecord,
  SearchDocument,
  SearchHit,
  SearchIndexPort,
} from "@kos/ports";
import { CORE_DB_MIGRATIONS, LATEST_CORE_DB_VERSION, type Migration } from "./migrations.js";

export interface SqliteStorageOptions {
  /** File path, or ":memory:". */
  path: string;
  /**
   * Where to write the pre-migration snapshot when an existing database must
   * be migrated. Required for file databases that may already hold data.
   */
  snapshotDir?: string;
  /** Optional content-addressed image directory; defaults to a sibling "blobs" directory. */
  blobDir?: string;
  /** Test hook: replace the migration list. */
  migrations?: readonly Migration[];
  /** Raw 32-byte database key. Omit only for in-memory and legacy adapter tests. */
  encryptionKey?: Uint8Array;
  /** Test hook / clock for snapshot names. */
  now?: () => Date;
}

type Db = InstanceType<typeof Database>;

export interface BlobPruneReport extends BlobPruneFileStats {
  /** Number of committed version bodies containing blob references or invalid JSON. */
  versionBodiesScanned: number;
  /** Number of pending/quarantined payloads containing blob references or invalid JSON. */
  remotePayloadsScanned: number;
  /** Number of distinct blob hashes referenced by durable workspace records. */
  distinctReferences: number;
  /** Total monotonic elapsed time for reference scanning and file reclamation. */
  durationMs: number;
}

function collectBlobReferences(value: unknown, hashes: Set<string>): void {
  if (typeof value === "string") {
    for (const match of value.matchAll(/blob:([0-9a-f]{64})/g)) {
      hashes.add(match[1] as string);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) collectBlobReferences(entry, hashes);
    return;
  }
  if (value && typeof value === "object") {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      collectBlobReferences(entry, hashes);
    }
  }
}

interface ItemRow {
  id: string;
  workspace_id: string;
  kind: ItemRecord["kind"];
  head_version_id: string;
  created_hlc: string;
  lifecycle_hlc: string;
  deleted_hlc: string | null;
}
interface VersionRow {
  id: string;
  item_id: string;
  workspace_id: string;
  content_hash: string;
  body_ref: string;
  author_device_id: string;
  hlc: string;
  parent_version_id: string | null;
}
interface EventRow {
  seq: number;
  event_id: string;
  workspace_id: string;
  device_id: string;
  hlc: string;
  actor: string;
  type: string;
  schema_version: number;
  payload: Buffer;
}
type PendingEventRow = Omit<EventRow, "seq">;
interface RejectedEventRow extends PendingEventRow {
  rejection_reason: string;
  rejected_at: string;
}
interface RejectedEventReviewRow {
  event_id: string;
  reviewed_at: string;
  reviewed_by_device_id: string;
  review_note: string | null;
}
interface RecoveredRemoteEventRow {
  source_rejected_event_id: string;
  recovery_event_id: string;
  item_id: string;
  source_version_id: string;
  version_id: string;
  parent_version_id: string;
  hlc: string;
  resolves_recovery_event_id: string | null;
  resolution_note: string | null;
}

function rawEventFromRow(row: PendingEventRow): RawEvent {
  return {
    eventId: row.event_id,
    workspaceId: row.workspace_id,
    deviceId: row.device_id,
    hlc: row.hlc,
    actor: row.actor,
    type: row.type,
    schemaVersion: row.schema_version,
    payload: JSON.parse(row.payload.toString("utf8")) as unknown,
  };
}

const toItem = (r: ItemRow): ItemRecord => ({
  id: r.id,
  workspaceId: r.workspace_id,
  kind: r.kind,
  headVersionId: r.head_version_id,
  createdHlc: r.created_hlc,
  lifecycleHlc: r.lifecycle_hlc,
  deletedHlc: r.deleted_hlc,
});
const toVersion = (r: VersionRow): VersionRecord => ({
  id: r.id,
  itemId: r.item_id,
  workspaceId: r.workspace_id,
  contentHash: r.content_hash,
  bodyRef: r.body_ref,
  authorDeviceId: r.author_device_id,
  hlc: r.hlc,
  parentVersionId: r.parent_version_id,
});

/** core.db: the system of record (architecture §3.3). */
export class SqliteStorage implements StoragePort, SearchIndexPort {
  private readonly stmts: ReturnType<typeof prepare>;
  private readonly commitTx: (events: readonly DomainEvent[]) => CommitResult;
  private readonly stageRemoteTx: (events: readonly DomainEvent[]) => StageRemoteEventsResult;
  private readonly commitPendingTx: (events: readonly DomainEvent[]) => CommitResult;
  private readonly rejectPendingTx: (rejections: readonly PendingRemoteEventRejection[]) => number;
  private readonly reviewRejectedTx: (eventId: string, reviewedByDeviceId: string, note: string | null) => void;
  private readonly replaceSearchDocumentTx: (document: SearchDocument) => void;
  private readonly rebuildSearchIndexTx: (documents: readonly SearchDocument[]) => void;
  private readonly replaceRecentSearchesTx: (queries: readonly string[]) => void;

  private constructor(
    private readonly db: Db,
    private readonly blobs: ContentAddressedBlobStore,
  ) {
    this.stmts = prepare(db);
    this.commitTx = db.transaction((events: readonly DomainEvent[]) => this.commitInTx(events));
    this.stageRemoteTx = db.transaction((events: readonly DomainEvent[]) => this.stageRemoteInTx(events));
    this.commitPendingTx = db.transaction((events: readonly DomainEvent[]) => this.commitPendingInTx(events));
    this.rejectPendingTx = db.transaction((rejections: readonly PendingRemoteEventRejection[]) =>
      this.rejectPendingInTx(rejections));
    this.reviewRejectedTx = db.transaction((eventId: string, reviewedByDeviceId: string, note: string | null) =>
      this.reviewRejectedInTx(eventId, reviewedByDeviceId, note));
    this.replaceSearchDocumentTx = db.transaction((document: SearchDocument) => {
      this.stmts.deleteSearchDocument.run(document.itemId);
      this.stmts.insertSearchDocument.run(document.itemId, document.versionId, document.updatedHlc, document.displayTitle, document.title, document.keywords, document.body);
    });
    this.rebuildSearchIndexTx = db.transaction((documents: readonly SearchDocument[]) => {
      this.stmts.clearSearchIndex.run();
      for (const document of documents) {
        this.stmts.insertSearchDocument.run(document.itemId, document.versionId, document.updatedHlc, document.displayTitle, document.title, document.keywords, document.body);
      }
    });
    this.replaceRecentSearchesTx = db.transaction((queries: readonly string[]) => {
      this.stmts.clearRecentSearches.run();
      const seen = new Set<string>();
      let position = 0;
      for (const rawQuery of queries) {
        if (position >= 10) break;
        const query = typeof rawQuery === "string" ? rawQuery.trim().replace(/\\s+/gu, " ").slice(0, 200) : "";
        const normalized = normalizeSearchText(query);
        if (!query || !normalized || seen.has(normalized)) continue;
        seen.add(normalized);
        this.stmts.insertRecentSearch.run(position, query, normalized);
        position += 1;
      }
    });
  }

  static open(options: SqliteStorageOptions): SqliteStorage {
    if (options.encryptionKey && options.path === ":memory:") {
      throw new Error("SQLite in-memory databases cannot provide encryption at rest.");
    }
    const db = new Database(options.path);
    let blobs: ContentAddressedBlobStore | undefined;
    try {
      if (options.encryptionKey) {
        db.pragma("cipher = 'chacha20'");
        const key = Buffer.from(options.encryptionKey);
        try {
          db.key(key);
        } finally {
          key.fill(0);
        }
        // A wrong key is only detected when the first encrypted page is read.
        db.prepare("SELECT name FROM sqlite_master LIMIT 1").all();
        db.pragma("temp_store = MEMORY");
      }
      db.pragma("journal_mode = WAL");
      db.pragma("synchronous = FULL"); // no acknowledged save is lost (risk R4)
      db.pragma("foreign_keys = ON");
      db.pragma("busy_timeout = 5000");
      migrate(db, options);
      blobs = new ContentAddressedBlobStore(
        options.path === ":memory:"
          ? undefined
          : options.blobDir ?? join(dirname(options.path), "blobs"),
        options.encryptionKey,
      );
    } catch (err) {
      blobs?.close();
      db.close();
      throw err;
    }
    if (!blobs) {
      db.close();
      throw new Error("Blob storage could not be initialised");
    }
    return new SqliteStorage(db, blobs);
  }

  /* --------------------------- meta --------------------------- */

  readMeta(key: string): string | undefined {
    const row = this.stmts.getMeta.get(key) as { value: string } | undefined;
    return row?.value;
  }

  writeMeta(key: string, value: string): void {
    this.stmts.putMeta.run(key, value);
  }

  putBlob(bytes: Uint8Array, mediaType: NoteImageMediaType): string {
    return this.blobs.put(bytes, mediaType);
  }

  getBlob(hash: string) {
    return this.blobs.get(hash);
  }

  /**
   * Reclaims blob files not referenced by any committed version, pending
   * delivery, or quarantined event. Must run before workspace writers start,
   * while the desktop application's single-instance lock is held.
   *
   * Quarantined payloads are deliberately included: a later corrective event
   * may reuse their immutable version content, including its image references.
   */
  pruneUnreferencedBlobs(): BlobPruneReport {
    const startedAt = process.hrtime.bigint();
    const referenced = new Set<string>();
    let versionBodiesScanned = 0;
    let remotePayloadsScanned = 0;

    // Image-free, valid note bodies never cross the SQLite/JS boundary. Invalid
    // values are included so corruption still aborts reclamation (fail closed).
    const versions = this.db.prepare(`
      SELECT body_ref FROM item_versions
      WHERE instr(body_ref, 'blob:') > 0 OR json_valid(body_ref) = 0
    `).iterate() as Iterable<{ body_ref: string }>;
    for (const version of versions) {
      versionBodiesScanned += 1;
      if (version.body_ref.startsWith("blob:")) {
        collectBlobReferences(version.body_ref, referenced);
      } else {
        const body = JSON.parse(version.body_ref) as unknown;
        collectBlobReferences(body, referenced);
      }
    }

    // Canonical event JSON is UTF-8. Keep referenced payloads, and also pass
    // malformed payloads to JS so they fail closed rather than being skipped.
    const remotePayloads = this.db.prepare(`
      SELECT payload FROM pending_remote_events
        WHERE instr(payload, X'626C6F623A') > 0 OR json_valid(CAST(payload AS TEXT)) = 0
      UNION ALL
      SELECT payload FROM rejected_remote_events
        WHERE instr(payload, X'626C6F623A') > 0 OR json_valid(CAST(payload AS TEXT)) = 0
    `).iterate() as Iterable<{ payload: Buffer }>;
    for (const row of remotePayloads) {
      remotePayloadsScanned += 1;
      // Fail closed: malformed durable data must never cause destructive GC.
      const payload = JSON.parse(row.payload.toString("utf8")) as unknown;
      collectBlobReferences(payload, referenced);
    }

    const files = this.blobs.removeUnreferenced(referenced);
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    return {
      ...files,
      versionBodiesScanned,
      remotePayloadsScanned,
      distinctReferences: referenced.size,
      durationMs,
    };
  }

  /* ---------------------- events + projection ---------------------- */

  commit(events: readonly DomainEvent[]): CommitResult {
    return this.commitTx(events);
  }

  stageRemoteEvents(events: readonly DomainEvent[]): StageRemoteEventsResult {
    return this.stageRemoteTx(events);
  }

  readPendingRemoteEvents(): DomainEvent[] {
    const rows = this.stmts.readPendingEvents.all() as PendingEventRow[];
    return rows.map((row) => parseEvent(rawEventFromRow(row)));
  }

  commitPendingEvents(events: readonly DomainEvent[]): CommitResult {
    return this.commitPendingTx(events);
  }

  rejectPendingRemoteEvents(rejections: readonly PendingRemoteEventRejection[]): number {
    return this.rejectPendingTx(rejections);
  }

  readRejectedRemoteEvents(): RejectedRemoteEvent[] {
    const rows = this.stmts.readRejectedEvents.all() as RejectedEventRow[];
    return rows.map((row) => ({
      event: parseEvent(rawEventFromRow(row)),
      reason: row.rejection_reason,
      rejectedAt: row.rejected_at,
    }));
  }

  recordRejectedRemoteEventReview(eventId: string, reviewedByDeviceId: string, note?: string): void {
    const reviewer = reviewedByDeviceId.trim();
    if (!reviewer || reviewer.length > 128) {
      throw new Error("A review must identify a device using 1 to 128 characters");
    }
    const normalizedNote = note?.trim() || null;
    if (normalizedNote !== null && normalizedNote.length > 512) {
      throw new Error("A review note must not exceed 512 characters");
    }
    this.reviewRejectedTx(eventId, reviewer, normalizedNote);
  }

  readRejectedRemoteEventReviews(): RejectedRemoteEventReview[] {
    const rows = this.stmts.readRejectedReviews.all() as RejectedEventReviewRow[];
    return rows.map((row) => ({
      eventId: row.event_id,
      reviewedAt: row.reviewed_at,
      reviewedByDeviceId: row.reviewed_by_device_id,
      note: row.review_note,
    }));
  }

  getEventById(eventId: string): DomainEvent | undefined {
    const row = this.stmts.getEventById.get(eventId) as EventRow | undefined;
    return row ? parseEvent(rawEventFromRow(row)) : undefined;
  }

  getRecoveredRemoteEvent(recoveryEventId: string): RecoveredRemoteEvent | undefined {
    const row = this.db.prepare(
      "SELECT * FROM recovered_remote_events WHERE recovery_event_id = ?",
    ).get(recoveryEventId) as RecoveredRemoteEventRow | undefined;
    return row ? {
      sourceRejectedEventId: row.source_rejected_event_id,
      recoveryEventId: row.recovery_event_id,
      itemId: row.item_id,
      sourceVersionId: row.source_version_id,
      versionId: row.version_id,
      parentVersionId: row.parent_version_id,
      hlc: row.hlc,
      resolvesRecoveryEventId: row.resolves_recovery_event_id,
      resolutionNote: row.resolution_note,
    } : undefined;
  }

  listRecoveredRemoteEvents(sourceRejectedEventId: string): RecoveredRemoteEvent[] {
    const rows = this.stmts.listRecoveredRemoteEvents.all(sourceRejectedEventId) as RecoveredRemoteEventRow[];
    return rows.map((row) => ({
      sourceRejectedEventId: row.source_rejected_event_id,
      recoveryEventId: row.recovery_event_id,
      itemId: row.item_id,
      sourceVersionId: row.source_version_id,
      versionId: row.version_id,
      parentVersionId: row.parent_version_id,
      hlc: row.hlc,
      resolvesRecoveryEventId: row.resolves_recovery_event_id,
      resolutionNote: row.resolution_note,
    }));
  }

  private reviewRejectedInTx(eventId: string, reviewedByDeviceId: string, note: string | null): void {
    if (!this.stmts.getRejectedEventById.get(eventId)) {
      throw new Error("Rejected remote event not found: " + eventId);
    }
    if (this.stmts.getRejectedReviewByEventId.get(eventId)) {
      throw new Error("Rejected remote event was already reviewed: " + eventId);
    }
    this.stmts.insertRejectedReview.run(eventId, reviewedByDeviceId, note);
  }

  private stageRemoteInTx(events: readonly DomainEvent[]): StageRemoteEventsResult {
    let committedDuplicates = 0;
    let rejectedDuplicates = 0;
    for (const event of events) {
      const rejected = this.stmts.getRejectedEventById.get(event.eventId) as RejectedEventRow | undefined;
      if (rejected) {
        const previous = parseEvent(rawEventFromRow(rejected));
        if (canonicalEventJson(previous) !== canonicalEventJson(event)) {
          throw new Error(`Conflicting rejected eventId: ${event.eventId}`);
        }
        rejectedDuplicates += 1;
        continue;
      }

      const committed = this.stmts.getEventById.get(event.eventId) as EventRow | undefined;
      if (committed) {
        const previous = parseEvent(rawEventFromRow(committed));
        if (canonicalEventJson(previous) !== canonicalEventJson(event)) {
          throw new Error(`Conflicting eventId: ${event.eventId}`);
        }
        committedDuplicates += 1;
        continue;
      }

      const pending = this.stmts.getPendingEventById.get(event.eventId) as PendingEventRow | undefined;
      if (pending) {
        const previous = parseEvent(rawEventFromRow(pending));
        if (canonicalEventJson(previous) !== canonicalEventJson(event)) {
          throw new Error(`Conflicting pending eventId: ${event.eventId}`);
        }
        continue;
      }

      this.stmts.insertPendingEvent.run(
        event.eventId, event.workspaceId, event.deviceId, event.hlc, event.actor,
        event.type, event.schemaVersion, Buffer.from(canonicalJson(event.payload), "utf8"),
      );
    }
    return { committedDuplicates, rejectedDuplicates };
  }

  private rejectPendingInTx(rejections: readonly PendingRemoteEventRejection[]): number {
    let moved = 0;
    for (const rejection of rejections) {
      const reason = rejection.reason.trim();
      if (!reason || reason.length > 512) {
        throw new Error("A rejection reason must contain between 1 and 512 characters");
      }
      const pending = this.stmts.getPendingEventById.get(rejection.eventId) as PendingEventRow | undefined;
      if (!pending) {
        // Repeated quarantine is idempotent, but a missing identity is not.
        const rejected = this.stmts.getRejectedEventById.get(rejection.eventId) as RejectedEventRow | undefined;
        if (rejected) continue;
        throw new Error(`Remote event is not staged: ${rejection.eventId}`);
      }
      this.stmts.insertRejectedEvent.run(
        pending.event_id, pending.workspace_id, pending.device_id, pending.hlc,
        pending.actor, pending.type, pending.schema_version, pending.payload, reason,
      );
      this.stmts.deletePendingEvent.run(rejection.eventId);
      moved += 1;
    }
    return moved;
  }

  private commitPendingInTx(events: readonly DomainEvent[]): CommitResult {
    // Verify the inbox copy before touching the append-only log. The enclosing
    // transaction makes projection and inbox acknowledgement one atomic step.
    for (const event of events) {
      const pending = this.stmts.getPendingEventById.get(event.eventId) as PendingEventRow | undefined;
      const committed = this.stmts.getEventById.get(event.eventId) as EventRow | undefined;
      const previousRow = pending ?? committed;
      if (!previousRow) throw new Error(`Remote event is not staged: ${event.eventId}`);
      const previous = parseEvent(rawEventFromRow(previousRow));
      if (canonicalEventJson(previous) !== canonicalEventJson(event)) {
        throw new Error(`Conflicting staged eventId: ${event.eventId}`);
      }
    }

    const result = this.commitInTx(events);
    for (const event of events) this.stmts.deletePendingEvent.run(event.eventId);
    return result;
  }

  private commitInTx(events: readonly DomainEvent[]): CommitResult {
    let appended = 0;
    let duplicates = 0;
    for (const e of events) {
      const existing = this.stmts.getEventById.get(e.eventId) as EventRow | undefined;
      if (existing) {
        const previous: RawEvent = {
          eventId: existing.event_id,
          workspaceId: existing.workspace_id,
          deviceId: existing.device_id,
          hlc: existing.hlc,
          actor: existing.actor,
          type: existing.type,
          schemaVersion: existing.schema_version,
          payload: JSON.parse(existing.payload.toString("utf8")) as unknown,
        };
        const previousEvent = parseEvent(previous);
        if (canonicalEventJson(previousEvent) !== canonicalEventJson(e)) {
          throw new Error(`Conflicting eventId: ${e.eventId}`);
        }
        duplicates += 1;
        continue;
      }

      // Do not use INSERT OR IGNORE here. The preflight above handles true
      // idempotent retries; a concurrent uniqueness collision must fail and
      // roll back rather than silently bypassing projection.
      this.stmts.insertEvent.run(
        e.eventId, e.workspaceId, e.deviceId, e.hlc, e.actor, e.type, e.schemaVersion,
        Buffer.from(canonicalJson(e.payload), "utf8"),
      );
      appended += 1;
      this.project(e);
    }
    return { appended, duplicates };
  }

  private project(e: DomainEvent): void {
    switch (e.type) {
      case "item.created": {
        const { itemId, kind, version } = e.payload;
        if (version.parentVersionId !== null) {
          throw new Error("item.created must establish a root version without a parent");
        }
        if (this.stmts.getVersion.get(version.versionId)) {
          throw new Error(`item.created reuses versionId ${version.versionId}`);
        }
        this.stmts.insertItem.run(itemId, e.workspaceId, kind, version.versionId, e.hlc, e.hlc);
        this.insertVersion(e, itemId, version);
        this.promoteHead(itemId, version.versionId, e.hlc);
        return;
      }
      case "item.version_added":
      case "item.version_recovered": {
        const { itemId, version } = e.payload;
        if (e.type === "item.version_recovered" && e.payload.resolvesRecoveryEventId) {
          const target = this.stmts.getRecoveredRemoteEvent.get(
            e.payload.resolvesRecoveryEventId,
          ) as RecoveredRemoteEventRow | undefined;
          if (!target) {
            throw new Error("Reconciliation target recovery branch does not exist");
          }
          if (target.source_rejected_event_id !== e.payload.sourceRejectedEventId ||
              target.item_id !== itemId ||
              target.source_version_id !== e.payload.sourceVersionId ||
              target.resolves_recovery_event_id !== null) {
            throw new Error("Reconciliation target must be an original recovery branch for the same source event and item");
          }
          if (version.parentVersionId !== target.version_id) {
            throw new Error("Reconciliation version must be a direct child of its selected recovery branch");
          }
        }
        const item = this.stmts.getItem.get(itemId) as ItemRow | undefined;
        if (!item) throw new Error(`${e.type} for unknown item ${itemId}`);
        if (item.workspace_id !== e.workspaceId) throw new Error("Cross-workspace event rejected");
        if (version.parentVersionId === null) {
          throw new Error(`${e.type} must reference a parent version`);
        }
        const parent = this.stmts.getVersion.get(version.parentVersionId) as VersionRow | undefined;
        if (!parent) throw new Error(`${e.type} for missing parent version ${version.parentVersionId}`);
        if (parent.item_id !== itemId || parent.workspace_id !== e.workspaceId) {
          throw new Error(`Cross-item version parent rejected: ${version.parentVersionId}`);
        }
        this.insertVersion(e, itemId, version);
        this.promoteHead(itemId, version.versionId, e.hlc);
        if (e.type === "item.version_recovered") {
          this.stmts.insertRecoveredRemoteEvent.run(
            e.payload.sourceRejectedEventId,
            e.eventId,
            itemId,
            e.payload.sourceVersionId,
            version.versionId,
            version.parentVersionId,
            e.hlc,
            e.payload.resolvesRecoveryEventId ?? null,
            e.payload.resolutionNote ?? null,
          );
        }
        return;
      }
      case "item.deleted":
      case "item.restored": {
        const { itemId } = e.payload;
        const item = this.stmts.getItem.get(itemId) as ItemRow | undefined;
        if (!item) throw new Error(`${e.type} for unknown item ${itemId}`);
        if (item.workspace_id !== e.workspaceId) throw new Error("Cross-workspace event rejected");
        if (compareHlc(e.hlc, item.lifecycle_hlc) > 0) {
          this.stmts.setLifecycle.run(e.hlc, e.type === "item.deleted" ? e.hlc : null, itemId);
        }
        return;
      }
    }
  }

  private insertVersion(e: DomainEvent, itemId: string, v: VersionPayload): void {
    this.stmts.insertVersion.run(
      v.versionId, itemId, e.workspaceId, v.contentHash, v.bodyRef, e.deviceId, e.hlc, v.parentVersionId,
    );
  }

  /** Head = version with the greatest HLC (last-writer-wins). */
  private promoteHead(itemId: string, versionId: string, hlc: string): void {
    const item = this.stmts.getItem.get(itemId) as ItemRow;
    if (item.head_version_id === versionId) return;
    const head = this.stmts.getVersion.get(item.head_version_id) as VersionRow | undefined;
    if (!head || compareHlc(hlc, head.hlc) > 0) this.stmts.setHead.run(versionId, itemId);
  }

  readEvents(afterSeq: number, limit = 1_000_000): StoredEvent[] {
    const rows = this.stmts.readEvents.all(afterSeq, limit) as EventRow[];
    return rows.map((r) => {
      const raw: RawEvent = {
        eventId: r.event_id,
        workspaceId: r.workspace_id,
        deviceId: r.device_id,
        hlc: r.hlc,
        actor: r.actor,
        type: r.type,
        schemaVersion: r.schema_version,
        payload: JSON.parse(r.payload.toString("utf8")) as unknown,
      };
      // Old payloads are upcast on read (Day-One Contract #6).
      return { ...parseEvent(raw), seq: r.seq };
    });
  }

  maxHlc(): string | undefined {
    const row = this.stmts.maxHlc.get() as { m: string | null };
    return row.m ?? undefined;
  }

  /* ----------------------------- reads ----------------------------- */

  getItem(itemId: string): ItemRecord | undefined {
    const r = this.stmts.getItem.get(itemId) as ItemRow | undefined;
    return r ? toItem(r) : undefined;
  }

  getVersion(versionId: string): VersionRecord | undefined {
    const r = this.stmts.getVersion.get(versionId) as VersionRow | undefined;
    return r ? toVersion(r) : undefined;
  }

  listItems(): ItemRecord[] {
    return (this.stmts.listItems.all() as ItemRow[]).map(toItem);
  }

  listVersions(itemId: string): VersionRecord[] {
    return (this.stmts.listVersions.all(itemId) as VersionRow[]).map(toVersion);
  }

  replaceSearchDocument(document: SearchDocument): void {
    this.replaceSearchDocumentTx(document);
  }

  removeSearchDocument(itemId: string): void {
    this.stmts.deleteSearchDocument.run(itemId);
  }

  rebuildSearchIndex(documents: readonly SearchDocument[]): void {
    this.rebuildSearchIndexTx(documents);
  }

  searchNotes(query: string, limit = 25): SearchHit[] {
    const match = buildFtsMatchQuery(query);
    if (!match) return [];
    const safeLimit = Number.isInteger(limit) ? Math.max(1, Math.min(50, limit)) : 25;
    return this.stmts.searchNotes.all(match, safeLimit) as SearchHit[];
  }

  getRecentSearches(): string[] {
    return (this.stmts.getRecentSearches.all() as Array<{ query: string }>).map((row) => row.query);
  }

  replaceRecentSearches(queries: readonly string[]): void {
    this.replaceRecentSearchesTx(queries);
  }

  close(): void {
    try {
      this.db.close();
    } finally {
      this.blobs.close();
    }
  }

  /** Test / diagnostics hook. */
  schemaVersion(): number {
    return this.db.pragma("user_version", { simple: true }) as number;
  }

  /** Test hook: raw handle, used only to prove DB-level invariants. */
  unsafeRawHandle(): Db {
    return this.db;
  }
}

function prepare(db: Db) {
  return {
    getMeta: db.prepare("SELECT value FROM meta WHERE key = ?"),
    putMeta: db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"),
    getEventById: db.prepare("SELECT * FROM events WHERE event_id = ?"),
    insertEvent: db.prepare(
      "INSERT INTO events (event_id, workspace_id, device_id, hlc, actor, type, schema_version, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    insertItem: db.prepare(
      "INSERT INTO items (id, workspace_id, kind, head_version_id, created_hlc, lifecycle_hlc) VALUES (?, ?, ?, ?, ?, ?)",
    ),
    insertVersion: db.prepare(
      "INSERT INTO item_versions (id, item_id, workspace_id, content_hash, body_ref, author_device_id, hlc, parent_version_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    setHead: db.prepare("UPDATE items SET head_version_id = ? WHERE id = ?"),
    setLifecycle: db.prepare("UPDATE items SET lifecycle_hlc = ?, deleted_hlc = ? WHERE id = ?"),
    getItem: db.prepare("SELECT * FROM items WHERE id = ?"),
    getVersion: db.prepare("SELECT * FROM item_versions WHERE id = ?"),
    listItems: db.prepare("SELECT * FROM items ORDER BY created_hlc ASC"),
    listVersions: db.prepare("SELECT * FROM item_versions WHERE item_id = ? ORDER BY hlc ASC"),
    deleteSearchDocument: db.prepare("DELETE FROM note_search WHERE item_id = ?"),
    clearSearchIndex: db.prepare("DELETE FROM note_search"),
    insertSearchDocument: db.prepare("INSERT INTO note_search (item_id, version_id, updated_hlc, display_title, title, keywords, body) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    searchNotes: db.prepare("SELECT item_id AS itemId, version_id AS versionId, updated_hlc AS updatedHlc, display_title AS title, ((length(highlight(note_search, 4, char(57344), char(57345))) - length(replace(highlight(note_search, 4, char(57344), char(57345)), char(57344), ''))) + (length(highlight(note_search, 6, char(57344), char(57345))) - length(replace(highlight(note_search, 6, char(57344), char(57345)), char(57344), '')))) AS matchCount, snippet(note_search, -1, char(57344), char(57345), ' … ', 18) AS snippet FROM note_search WHERE note_search MATCH ? ORDER BY bm25(note_search, 0.0, 0.0, 0.0, 0.0, 6.0, 2.5, 1.0) ASC, updated_hlc DESC LIMIT ?"),
    clearRecentSearches: db.prepare("DELETE FROM search_history"),
    getRecentSearches: db.prepare("SELECT query FROM search_history ORDER BY position ASC"),
    insertRecentSearch: db.prepare("INSERT INTO search_history (position, query, normalized_query) VALUES (?, ?, ?)"),
    readEvents: db.prepare("SELECT * FROM events WHERE seq > ? ORDER BY seq ASC LIMIT ?"),
    insertPendingEvent: db.prepare(
      "INSERT INTO pending_remote_events (event_id, workspace_id, device_id, hlc, actor, type, schema_version, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    getPendingEventById: db.prepare("SELECT * FROM pending_remote_events WHERE event_id = ?"),
    readPendingEvents: db.prepare("SELECT * FROM pending_remote_events ORDER BY hlc ASC, event_id ASC"),
    deletePendingEvent: db.prepare("DELETE FROM pending_remote_events WHERE event_id = ?"),
    getRejectedEventById: db.prepare("SELECT * FROM rejected_remote_events WHERE event_id = ?"),
    insertRejectedEvent: db.prepare(
      "INSERT INTO rejected_remote_events (event_id, workspace_id, device_id, hlc, actor, type, schema_version, payload, rejection_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    readRejectedEvents: db.prepare("SELECT * FROM rejected_remote_events ORDER BY rejected_at ASC, event_id ASC"),
    getRejectedReviewByEventId: db.prepare("SELECT * FROM rejected_remote_event_reviews WHERE event_id = ?"),
    insertRejectedReview: db.prepare(
      "INSERT INTO rejected_remote_event_reviews (event_id, reviewed_by_device_id, review_note) VALUES (?, ?, ?)",
    ),
    readRejectedReviews: db.prepare(
      "SELECT * FROM rejected_remote_event_reviews ORDER BY reviewed_at ASC, event_id ASC",
    ),
    getRecoveredRemoteEvent: db.prepare(
      "SELECT * FROM recovered_remote_events WHERE recovery_event_id = ?",
    ),
    listRecoveredRemoteEvents: db.prepare(
      "SELECT * FROM recovered_remote_events WHERE source_rejected_event_id = ? ORDER BY hlc ASC, recovery_event_id ASC",
    ),
    insertRecoveredRemoteEvent: db.prepare(
      "INSERT INTO recovered_remote_events (source_rejected_event_id, recovery_event_id, item_id, source_version_id, version_id, parent_version_id, hlc, resolves_recovery_event_id, resolution_note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    maxHlc: db.prepare(`SELECT MAX(hlc) AS m FROM (
      SELECT hlc FROM events
      UNION ALL
      SELECT hlc FROM pending_remote_events
      UNION ALL
      SELECT hlc FROM rejected_remote_events
    )`),
  };
}

/* ------------------------------------------------------------------ */

function migrate(db: Db, options: SqliteStorageOptions): void {
  const migrations = options.migrations ?? CORE_DB_MIGRATIONS;
  const latest = migrations[migrations.length - 1]?.version ?? 0;
  const current = db.pragma("user_version", { simple: true }) as number;

  if (current > latest) {
    throw new Error(
      `core.db is at schema version ${current}, newer than this app (${latest}). Update the app; the database is left untouched.`,
    );
  }
  if (current === latest) return;

  // A database that already has a schema holds user data: snapshot first.
  if (current > 0 && options.path !== ":memory:") {
    if (!options.snapshotDir) throw new Error("snapshotDir is required to migrate an existing database");
    snapshot(db, options, current);
  }

  for (const m of migrations) {
    if (m.version <= current) continue;
    db.exec("BEGIN");
    try {
      db.exec(m.up);
      db.pragma(`user_version = ${m.version}`);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw new Error(`Migration ${m.version} (${m.description}) failed: ${(err as Error).message}`);
    }
  }
}

function snapshot(db: Db, options: SqliteStorageOptions, fromVersion: number): void {
  const dir = options.snapshotDir as string;
  const stamp = (options.now?.() ?? new Date()).toISOString().replace(/[:.]/g, "-");
  const file = `${dir}/core.pre-migration-v${fromVersion}-${stamp}.db`;
  if (options.encryptionKey) {
    // Checkpoint first, then byte-copy the encrypted pages. VACUUM INTO can
    // create a plaintext target unless its encryption URI is configured.
    const checkpoint = db.pragma("wal_checkpoint(TRUNCATE)") as Array<{ busy: number }>;
    if (checkpoint[0]?.busy) throw new Error("Could not checkpoint the encrypted database before snapshotting.");
    copyFileSync(options.path, file);
    chmodSync(file, 0o600);
    return;
  }
  // VACUUM INTO writes a consistent, defragmented copy of a legacy plaintext database.
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
}

export { LATEST_CORE_DB_VERSION };

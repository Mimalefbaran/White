import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { storageContract } from "@kos/ports/contract";
import { blake3Hex, createHlcClock, createUuidV7Generator, type DomainEvent } from "@kos/domain";
import { ContentAddressedBlobStore } from "./blob-store.js";
import { SqliteStorage } from "./sqlite-storage.js";
import { CORE_DB_MIGRATIONS, LATEST_CORE_DB_VERSION, type Migration } from "./migrations.js";

// Every adapter must pass the shared contract.
storageContract("SqliteStorage (:memory:)", () => SqliteStorage.open({ path: ":memory:" }));

describe("SqliteStorage: content-addressed blobs", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "kos-blobs-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it("writes identical image bytes once and reads them after reopening", () => {
    const path = join(dir, "core.db");
    const blobDir = join(dir, "blobs");
    const bytes = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]);

    const first = SqliteStorage.open({ path, blobDir });
    const hash = first.putBlob(bytes, "image/webp");
    expect(readdirSync(blobDir)).toEqual([hash]);
    expect(first.putBlob(bytes, "image/webp")).toBe(hash);
    expect(readdirSync(blobDir)).toEqual([hash]);
    first.close();

    const reopened = SqliteStorage.open({ path, blobDir });
    expect(reopened.getBlob(hash)).toEqual({ mediaType: "image/webp", bytes });
    reopened.close();
  });

  it("reclaims crash-created orphan blobs while retaining committed, pending and quarantined references", () => {
    const path = join(dir, "core.db");
    const blobDir = join(dir, "blobs");
    let now = 1_800_000_000_000;
    const ids = createUuidV7Generator({ nowMs: () => now++, randomBytes });
    const workspaceId = ids();
    const deviceId = ids();
    const clock = createHlcClock(deviceId, () => now++);
    const storage = SqliteStorage.open({ path, blobDir });

    const put = (value: number) => storage.putBlob(new Uint8Array([82, 73, 70, 70, value, 0, 0, 0, 87, 69, 66, 80]), "image/webp");
    const committedHash = put(1);
    const pendingHash = put(2);
    const rejectedHash = put(3);
    const orphanHash = put(4);
    const bodyRef = (hash: string, title: string) => JSON.stringify({
      title,
      doc: { type: "doc", content: [] },
      images: [{ id: title, src: "blob:" + hash }],
    });

    const committedBody = bodyRef(committedHash, "committed");
    const itemId = ids();
    const committed: DomainEvent = {
      eventId: ids(),
      workspaceId,
      deviceId,
      hlc: clock.tick(),
      actor: "user",
      type: "item.created",
      schemaVersion: 1,
      payload: {
        itemId,
        kind: "note",
        version: {
          versionId: ids(),
          contentHash: blake3Hex(committedBody),
          bodyRef: committedBody,
          parentVersionId: null,
        },
      },
    };
    storage.commit([committed]);

    const makePendingVersion = (hash: string, title: string, itemId: string): DomainEvent => {
      const body = bodyRef(hash, title);
      return {
        eventId: ids(),
        workspaceId,
        deviceId,
        hlc: clock.tick(),
        actor: "user",
        type: "item.version_added",
        schemaVersion: 1,
        payload: {
          itemId,
          version: {
            versionId: ids(),
            contentHash: blake3Hex(body),
            bodyRef: body,
            parentVersionId: ids(),
          },
        },
      };
    };
    const pending = makePendingVersion(pendingHash, "pending", ids());
    const rejected = makePendingVersion(rejectedHash, "rejected", ids());
    storage.stageRemoteEvents([pending, rejected]);
    expect(storage.rejectPendingRemoteEvents([{
      eventId: rejected.eventId,
      reason: "retained for corrective recovery",
    }])).toBe(1);
    storage.close();

    // Simulates a process that had published a blob but exited before its event
    // could be committed or staged. Reclamation runs only on the next activation.
    const reopened = SqliteStorage.open({ path, blobDir });
    const report = reopened.pruneUnreferencedBlobs();
    expect(report).toMatchObject({
      scanned: 4,
      retained: 3,
      removed: 1,
      versionBodiesScanned: 1,
      remotePayloadsScanned: 2,
      distinctReferences: 3,
    });
    expect(Number.isFinite(report.durationMs)).toBe(true);
    expect(report.durationMs).toBeGreaterThanOrEqual(0);
    expect(readdirSync(blobDir).sort()).toEqual(
      [committedHash, pendingHash, rejectedHash].sort(),
    );
    expect(reopened.getBlob(committedHash)?.bytes).toBeDefined();
    expect(reopened.getBlob(pendingHash)?.bytes).toBeDefined();
    expect(reopened.getBlob(rejectedHash)?.bytes).toBeDefined();
    expect(reopened.getBlob(orphanHash)).toBeUndefined();
    reopened.close();
  });

  it("filters a large text-only history and mixed pending inbox during blob reclamation", () => {
    const path = join(dir, "core.db");
    const blobDir = join(dir, "blobs");
    let now = 1_800_000_000_000;
    const ids = createUuidV7Generator({ nowMs: () => now++, randomBytes });
    const workspaceId = ids();
    const deviceId = ids();
    const clock = createHlcClock(deviceId, () => now++);
    const storage = SqliteStorage.open({ path, blobDir });

    const referencedHashes: string[] = [];
    for (let index = 0; index < 64; index += 1) {
      const bytes = new Uint8Array([82, 73, 70, 70, index, 0, 0, 0, 87, 69, 66, 80]);
      referencedHashes.push(storage.putBlob(bytes, "image/webp"));
    }
    const orphanHash = storage.putBlob(
      new Uint8Array([82, 73, 70, 70, 255, 0, 0, 0, 87, 69, 66, 80]),
      "image/webp",
    );

    const textOnlyItemId = ids();
    let parentVersionId: string | null = null;
    const textOnlyHistory: DomainEvent[] = [];
    for (let index = 0; index < 1_500; index += 1) {
      const bodyRef = JSON.stringify({
        title: "text-only-history-" + index,
        doc: { type: "doc", content: [] },
      });
      const versionId = ids();
      const version = {
        versionId,
        contentHash: blake3Hex(bodyRef),
        bodyRef,
        parentVersionId,
      };
      const envelope = {
        eventId: ids(),
        workspaceId,
        deviceId,
        hlc: clock.tick(),
        actor: "user" as const,
        schemaVersion: 1,
      };
      if (index === 0) {
        textOnlyHistory.push({
          ...envelope,
          type: "item.created",
          payload: { itemId: textOnlyItemId, kind: "note", version },
        });
      } else {
        textOnlyHistory.push({
          ...envelope,
          type: "item.version_added",
          payload: { itemId: textOnlyItemId, version },
        });
      }
      parentVersionId = versionId;
    }
    storage.commit(textOnlyHistory);

    const insert = storage.unsafeRawHandle().prepare(
      "INSERT INTO pending_remote_events (event_id, workspace_id, device_id, hlc, actor, type, schema_version, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const insertMany = storage.unsafeRawHandle().transaction(() => {
      for (let index = 0; index < 1_500; index += 1) {
        const hash = referencedHashes[index % referencedHashes.length]!;
        const payload = JSON.stringify({
          itemId: ids(),
          version: { bodyRef: JSON.stringify({ images: [{ src: "blob:" + hash }] }) },
        });
        insert.run(
          ids(),
          workspaceId,
          deviceId,
          "0000000000001-" + String(index).padStart(6, "0") + "-device",
          "user",
          "item.version_added",
          1,
          Buffer.from(payload, "utf8"),
        );
      }
      // A much larger image-free inbox should be discarded by SQLite's
      // marker/JSON-validity predicate before payloads cross into JavaScript.
      for (let index = 0; index < 10_000; index += 1) {
        const payload = JSON.stringify({
          itemId: ids(),
          version: { bodyRef: JSON.stringify({ title: "text-only-" + index, doc: { type: "doc", content: [] } }) },
        });
        insert.run(
          ids(),
          workspaceId,
          deviceId,
          "0000000000002-" + String(index).padStart(6, "0") + "-device",
          "user",
          "item.version_added",
          1,
          Buffer.from(payload, "utf8"),
        );
      }
    });
    insertMany();

    const report = storage.pruneUnreferencedBlobs();
    expect(report).toMatchObject({
      scanned: 65,
      retained: 64,
      removed: 1,
      versionBodiesScanned: 0,
      remotePayloadsScanned: 1_500,
      distinctReferences: 64,
    });
    expect(Number.isFinite(report.durationMs)).toBe(true);
    expect(report.durationMs).toBeGreaterThanOrEqual(0);
    expect(storage.getBlob(orphanHash)).toBeUndefined();
    for (const hash of referencedHashes) {
      expect(storage.getBlob(hash)).toBeDefined();
    }
    storage.close();
  });

  it("reclaims only unreachable encrypted blobs after reopening an encrypted workspace", () => {
    const path = join(dir, "encrypted-core.db");
    const blobDir = join(dir, "encrypted-blobs");
    const key = randomBytes(32);
    let now = 1_800_000_000_000;
    const ids = createUuidV7Generator({ nowMs: () => now++, randomBytes });
    const workspaceId = ids();
    const deviceId = ids();
    const clock = createHlcClock(deviceId, () => now++);
    const storage = SqliteStorage.open({ path, blobDir, encryptionKey: key });

    const put = (value: number) => storage.putBlob(
      new Uint8Array([82, 73, 70, 70, value, 0, 0, 0, 87, 69, 66, 80]),
      "image/webp",
    );
    const committedHash = put(11);
    const pendingHash = put(12);
    const rejectedHash = put(13);
    const orphanHash = put(14);
    for (const hash of [committedHash, pendingHash, rejectedHash, orphanHash]) {
      expect(readFileSync(join(blobDir, hash)).subarray(0, 8).toString("ascii")).toBe("KOSBLOB2");
    }

    const bodyRef = (hash: string, title: string) => JSON.stringify({
      title,
      doc: { type: "doc", content: [] },
      images: [{ id: title, src: "blob:" + hash }],
    });
    const committedBody = bodyRef(committedHash, "encrypted-committed");
    const itemId = ids();
    const created: DomainEvent = {
      eventId: ids(),
      workspaceId,
      deviceId,
      hlc: clock.tick(),
      actor: "user",
      type: "item.created",
      schemaVersion: 1,
      payload: {
        itemId,
        kind: "note",
        version: {
          versionId: ids(),
          contentHash: blake3Hex(committedBody),
          bodyRef: committedBody,
          parentVersionId: null,
        },
      },
    };
    storage.commit([created]);

    const makeRemoteVersion = (hash: string, title: string): DomainEvent => {
      const body = bodyRef(hash, title);
      return {
        eventId: ids(),
        workspaceId,
        deviceId,
        hlc: clock.tick(),
        actor: "user",
        type: "item.version_added",
        schemaVersion: 1,
        payload: {
          itemId: ids(),
          version: {
            versionId: ids(),
            contentHash: blake3Hex(body),
            bodyRef: body,
            parentVersionId: ids(),
          },
        },
      };
    };
    const pending = makeRemoteVersion(pendingHash, "encrypted-pending");
    const rejected = makeRemoteVersion(rejectedHash, "encrypted-rejected");
    storage.stageRemoteEvents([pending, rejected]);
    storage.rejectPendingRemoteEvents([{
      eventId: rejected.eventId,
      reason: "preserve encrypted recovery source",
    }]);
    storage.close();

    try {
      const reopened = SqliteStorage.open({ path, blobDir, encryptionKey: key });
      try {
        const report = reopened.pruneUnreferencedBlobs();
        expect(report).toMatchObject({
          scanned: 4,
          retained: 3,
          removed: 1,
          distinctReferences: 3,
        });
        expect(reopened.getBlob(committedHash)).toBeDefined();
        expect(reopened.getBlob(pendingHash)).toBeDefined();
        expect(reopened.getBlob(rejectedHash)).toBeDefined();
        expect(reopened.getBlob(orphanHash)).toBeUndefined();
        expect(readdirSync(blobDir).sort()).toEqual(
          [committedHash, pendingHash, rejectedHash].sort(),
        );
      } finally {
        reopened.close();
      }
    } finally {
      key.fill(0);
    }
  });

  it("fails closed when a quarantined payload cannot be decoded", () => {
    const path = join(dir, "core.db");
    const blobDir = join(dir, "blobs");
    const storage = SqliteStorage.open({ path, blobDir });
    const orphanHash = storage.putBlob(new Uint8Array([82, 73, 70, 70, 9, 0, 0, 0, 87, 69, 66, 80]), "image/webp");
    storage.unsafeRawHandle().prepare(
      "INSERT INTO rejected_remote_events (event_id, workspace_id, device_id, hlc, actor, type, schema_version, payload, rejection_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run("malformed-event", "workspace", "device", "hlc", "user", "item.version_added", 1,
      Buffer.from("{"), "malformed durable payload");

    expect(() => storage.pruneUnreferencedBlobs()).toThrow();
    expect(storage.getBlob(orphanHash)).toBeDefined();
    storage.close();
  });
});

describe("ContentAddressedBlobStore: interrupted atomic replacement recovery", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "kos-blob-recovery-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it("restores the only backup and upgrades it when a process stops before publishing encrypted bytes", () => {
    const key = randomBytes(32);
    const bytes = new Uint8Array([82, 73, 70, 70, 7, 0, 0, 0, 87, 69, 66, 80, 1, 2, 3]);
    const legacy = new ContentAddressedBlobStore(dir);
    const hash = legacy.put(bytes, "image/webp");
    legacy.close();

    const target = join(dir, hash);
    const backup = target + ".replace-deadbeef";
    renameSync(target, backup);
    const abandonedTemporary = join(dir, ".tmp-upgrade-" + hash + "-deadbeef");
    writeFileSync(abandonedTemporary, Buffer.from("incomplete encrypted payload"));

    const recovered = new ContentAddressedBlobStore(dir, key);
    try {
      expect(recovered.get(hash)).toEqual({ mediaType: "image/webp", bytes });
      const encoded = readFileSync(target);
      expect(encoded.subarray(0, 8).toString("ascii")).toBe("KOSBLOB2");
      expect(readdirSync(dir)).toEqual([hash]);
    } finally {
      recovered.close();
      key.fill(0);
    }
  });

  it("keeps the published encrypted target and removes its stale plaintext backup", () => {
    const key = randomBytes(32);
    const bytes = new Uint8Array([82, 73, 70, 70, 8, 0, 0, 0, 87, 69, 66, 80, 4, 5, 6]);
    const legacyDir = join(dir, "legacy");
    const encryptedDir = join(dir, "encrypted");
    mkdirSync(legacyDir);
    mkdirSync(encryptedDir);

    const legacy = new ContentAddressedBlobStore(legacyDir);
    const hash = legacy.put(bytes, "image/webp");
    legacy.close();

    const encrypted = new ContentAddressedBlobStore(encryptedDir, key);
    encrypted.put(bytes, "image/webp");
    encrypted.close();

    const target = join(dir, hash);
    const backup = target + ".replace-cafebabe";
    copyFileSync(join(encryptedDir, hash), target);
    copyFileSync(join(legacyDir, hash), backup);
    rmSync(legacyDir, { recursive: true, force: true });
    rmSync(encryptedDir, { recursive: true, force: true });
    writeFileSync(join(dir, ".tmp-" + hash + "-deadbeef"), Buffer.from("abandoned write"));

    const recovered = new ContentAddressedBlobStore(dir, key);
    try {
      expect(recovered.get(hash)).toEqual({ mediaType: "image/webp", bytes });
      expect(readFileSync(target).subarray(0, 8).toString("ascii")).toBe("KOSBLOB2");
      expect(readdirSync(dir)).toEqual([hash]);
    } finally {
      recovered.close();
      key.fill(0);
    }
  });
});

describe("SqliteStorage: durable replication inbox", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "kos-inbox-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it("preserves pending and quarantined deliveries across a process restart", () => {
    const path = join(dir, "core.db");
    let now = 1_800_000_000_000;
    const ids = createUuidV7Generator({ nowMs: () => now++, randomBytes });
    const workspaceId = ids();
    const deviceId = ids();
    const itemId = ids();
    const hlc = createHlcClock(deviceId, () => now++);
    const pending: DomainEvent = {
      eventId: ids(),
      workspaceId,
      deviceId,
      hlc: hlc.tick(),
      actor: "user",
      type: "item.deleted",
      schemaVersion: 1,
      payload: { itemId: ids() },
    };
    const rejected: DomainEvent = {
      eventId: ids(),
      workspaceId,
      deviceId,
      hlc: hlc.tick(),
      actor: "user",
      type: "item.deleted",
      schemaVersion: 1,
      payload: { itemId },
    };

    const first = SqliteStorage.open({ path, snapshotDir: dir });
    expect(first.stageRemoteEvents([pending, rejected])).toEqual({
      committedDuplicates: 0,
      rejectedDuplicates: 0,
    });
    expect(first.rejectPendingRemoteEvents([{
      eventId: rejected.eventId,
      reason: "source item identity was permanently rejected",
    }])).toBe(1);
    expect(first.readPendingRemoteEvents()).toEqual([pending]);
    expect(first.readRejectedRemoteEvents().map((entry) => ({
      event: entry.event,
      reason: entry.reason,
    }))).toEqual([{
      event: rejected,
      reason: "source item identity was permanently rejected",
    }]);
    first.close();

    const reopened = SqliteStorage.open({ path, snapshotDir: dir });
    expect(reopened.readPendingRemoteEvents()).toEqual([pending]);
    expect(reopened.readRejectedRemoteEvents().map((entry) => ({
      event: entry.event,
      reason: entry.reason,
    }))).toEqual([{
      event: rejected,
      reason: "source item identity was permanently rejected",
    }]);

    // A projection failure after restart must not acknowledge or lose the inbox copy.
    expect(() => reopened.commitPendingEvents([pending])).toThrow(/unknown item/);
    expect(reopened.readPendingRemoteEvents()).toEqual([pending]);
    expect(reopened.readEvents(0)).toEqual([]);

    // Re-delivery is classified against the durable inbox/quarantine state.
    expect(reopened.stageRemoteEvents([pending, rejected])).toEqual({
      committedDuplicates: 0,
      rejectedDuplicates: 1,
    });
    expect(reopened.readPendingRemoteEvents()).toEqual([pending]);
    expect(reopened.readRejectedRemoteEvents()).toHaveLength(1);
    reopened.close();
  });
});

describe("SqliteStorage: database-level invariants (Day-One Contract #2)", () => {
  const seed = () => {
    const s = SqliteStorage.open({ path: ":memory:" });
    const db = s.unsafeRawHandle();
    // Deferred foreign keys: the circular items <-> item_versions rows need one transaction.
    db.exec(`
      BEGIN;
      INSERT INTO items (id, workspace_id, kind, head_version_id, created_hlc) VALUES ('i', 'w', 'note', 'v', 'h1');
      INSERT INTO item_versions (id, item_id, workspace_id, content_hash, body_ref, author_device_id, hlc)
        VALUES ('v', 'i', 'w', 'c', '{}', 'd', 'h1');
      INSERT INTO events (event_id, workspace_id, device_id, hlc, actor, type, schema_version, payload)
        VALUES ('e', 'w', 'd', 'h1', 'user', 'item.created', 1, x'7b7d');
      COMMIT;
    `);
    return db;
  };

  it("refuses to update or delete item versions", () => {
    const db = seed();
    expect(() => db.exec("UPDATE item_versions SET body_ref = 'x'")).toThrow(/append-only/);
    expect(() => db.exec("DELETE FROM item_versions")).toThrow(/append-only/);
  });

  it("refuses to update or delete events", () => {
    const db = seed();
    expect(() => db.exec("UPDATE events SET type = 'x'")).toThrow(/append-only/);
    expect(() => db.exec("DELETE FROM events")).toThrow(/append-only/);
  });

  it("never hard-deletes items and never changes their identity", () => {
    const db = seed();
    expect(() => db.exec("DELETE FROM items")).toThrow(/tombstoned/);
    expect(() => db.exec("UPDATE items SET workspace_id = 'other'")).toThrow(/immutable/);
    expect(() => db.exec("UPDATE items SET kind = 'file'")).toThrow(/immutable/);
    // Tombstoning (deleted_hlc) and head changes stay possible.
    expect(() => db.exec("UPDATE items SET deleted_hlc = 'h9'")).not.toThrow();
  });

  it("rejects a version whose workspace differs from its item's workspace", () => {
    const db = seed();
    db.exec("BEGIN");
    db.exec(`INSERT INTO item_versions (id, item_id, workspace_id, content_hash, body_ref, author_device_id, hlc)
             VALUES ('v2', 'i', 'OTHER', 'c', '{}', 'd', 'h2')`);
    expect(() => db.exec("COMMIT")).toThrow(/FOREIGN KEY/);
    db.exec("ROLLBACK");
  });
});

describe("SqliteStorage: quarantined-event review receipts", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "kos-reviews-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it("persists immutable review receipts across reopening", () => {
    const path = join(dir, "core.db");
    const storage = SqliteStorage.open({ path, snapshotDir: dir });
    storage.unsafeRawHandle().prepare(
      "INSERT INTO rejected_remote_events (event_id, workspace_id, device_id, hlc, actor, type, schema_version, payload, rejection_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run("event-1", "workspace-1", "device-1", "0000000000001-000000-device-1", "user",
      "item.created", 1, Buffer.from("{}"), "causal conflict");
    storage.recordRejectedRemoteEventReview("event-1", "reviewer-device", "Investigated with source device.");
    const before = storage.readRejectedRemoteEventReviews();
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({
      eventId: "event-1",
      reviewedByDeviceId: "reviewer-device",
      note: "Investigated with source device.",
    });
    expect(() => storage.recordRejectedRemoteEventReview("event-1", "reviewer-device"))
      .toThrow(/already reviewed/);
    expect(() => storage.unsafeRawHandle().prepare(
      "UPDATE rejected_remote_event_reviews SET review_note = 'tampered'",
    ).run()).toThrow(/append-only/);
    expect(() => storage.unsafeRawHandle().prepare(
      "DELETE FROM rejected_remote_event_reviews",
    ).run()).toThrow(/append-only/);
    storage.close();

    const reopened = SqliteStorage.open({ path, snapshotDir: dir });
    expect(reopened.readRejectedRemoteEventReviews()).toEqual(before);
    const retained = reopened.unsafeRawHandle().prepare(
      "SELECT COUNT(*) AS count FROM rejected_remote_events WHERE event_id = ?",
    ).get("event-1") as { count: number };
    expect(retained.count).toBe(1);
    reopened.close();
  });
});

describe("SqliteStorage: recovered remote event projections", () => {
  it("refuses to update or delete a corrective-event projection", () => {
    const storage = SqliteStorage.open({ path: ":memory:" });
    const db = storage.unsafeRawHandle();
    db.prepare(
      "INSERT INTO events (event_id, workspace_id, device_id, hlc, actor, type, schema_version, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run("recovery-event", "workspace", "device", "hlc", "user", "item.version_recovered", 1, Buffer.from("{}"));
    db.prepare(
      "INSERT INTO recovered_remote_events (source_rejected_event_id, recovery_event_id, item_id, source_version_id, version_id, parent_version_id, hlc) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run("rejected-source", "recovery-event", "item", "source-version", "new-version", "parent-version", "hlc");

    expect(() => db.prepare(
      "UPDATE recovered_remote_events SET parent_version_id = 'tampered'",
    ).run()).toThrow(/append-only/);
    expect(() => db.prepare("DELETE FROM recovered_remote_events").run())
      .toThrow(/append-only/);
    storage.close();
  });
});


describe("SqliteStorage: reconciliation note migration", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "kos-reconcile-migration-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it("adds the optional reconciliation note when upgrading a version-seven workspace", () => {
    const path = join(dir, "core.db");
    const versionSeven = new Database(path);
    versionSeven.pragma("foreign_keys = ON");
    for (const migration of CORE_DB_MIGRATIONS.slice(0, 7)) {
      versionSeven.exec("BEGIN");
      try {
        versionSeven.exec(migration.up);
        versionSeven.pragma(`user_version = ${migration.version}`);
        versionSeven.exec("COMMIT");
      } catch (error) {
        versionSeven.exec("ROLLBACK");
        versionSeven.close();
        throw error;
      }
    }
    expect(versionSeven.pragma("user_version", { simple: true })).toBe(7);
    versionSeven.close();

    const upgraded = SqliteStorage.open({ path, snapshotDir: dir });
    expect(upgraded.schemaVersion()).toBe(LATEST_CORE_DB_VERSION);
    const columns = upgraded.unsafeRawHandle().pragma("table_info(recovered_remote_events)") as Array<{ name: string }>;
    expect(columns.some((column) => column.name === "resolution_note")).toBe(true);
    upgraded.close();
  });
});

describe("SqliteStorage: encrypted file support", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "kos-encrypted-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it("encrypts new database files and refuses to open them without the key", () => {
    const path = join(dir, "core.db");
    const key = randomBytes(32);
    const storage = SqliteStorage.open({ path, snapshotDir: dir, encryptionKey: key });
    storage.writeMeta("secret", "private workspace data");
    storage.close();

    expect(() => SqliteStorage.open({ path, snapshotDir: dir })).toThrow();
    const wrongKey = randomBytes(32);
    expect(() => SqliteStorage.open({ path, snapshotDir: dir, encryptionKey: wrongKey })).toThrow();
    wrongKey.fill(0);

    const reopened = SqliteStorage.open({ path, snapshotDir: dir, encryptionKey: key });
    expect(reopened.readMeta("secret")).toBe("private workspace data");
    reopened.close();
    key.fill(0);
  });

  it("recovers committed and uncommitted encrypted WAL frames after abrupt process exit", () => {
    const path = join(dir, "encrypted-crash.db");
    const key = randomBytes(32);
    const initial = SqliteStorage.open({ path, snapshotDir: dir, encryptionKey: key });
    initial.writeMeta("baseline", "encrypted");
    initial.close();

    const databaseModule = import.meta.resolve("better-sqlite3-multiple-ciphers");
    const exitEncryptedProcess = (transaction: string) => {
      const script = `
        import Database from ${JSON.stringify(databaseModule)};
        const db = new Database(${JSON.stringify(path)});
        db.pragma("cipher = 'chacha20'");
        const key = Buffer.from(${JSON.stringify(key.toString("hex"))}, "hex");
        try {
          db.key(key);
        } finally {
          key.fill(0);
        }
        db.prepare("SELECT name FROM sqlite_master LIMIT 1").all();
        db.pragma("journal_mode = WAL");
        db.pragma("synchronous = FULL");
        ${transaction}
        process.exit(0);
      `;
      const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
        cwd: process.cwd(),
        encoding: "utf8",
        timeout: 15_000,
      });
      if (child.error) throw child.error;
      expect(child.status, child.stderr || child.stdout).toBe(0);
    };

    try {
      exitEncryptedProcess(`
        db.exec("BEGIN IMMEDIATE");
        db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)").run("encrypted-crash-uncommitted", "must-rollback");
      `);
      const afterRollback = SqliteStorage.open({ path, snapshotDir: dir, encryptionKey: key });
      expect(afterRollback.readMeta("encrypted-crash-uncommitted")).toBeUndefined();
      afterRollback.close();

      exitEncryptedProcess(`
        db.exec("BEGIN IMMEDIATE");
        db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)").run("encrypted-crash-committed", "durable-after-process-exit");
        db.exec("COMMIT");
      `);

      const walPath = path + "-wal";
      expect(existsSync(walPath)).toBe(true);
      expect(statSync(walPath).size).toBeGreaterThan(0);

      const recovered = SqliteStorage.open({ path, snapshotDir: dir, encryptionKey: key });
      expect(recovered.readMeta("baseline")).toBe("encrypted");
      expect(recovered.readMeta("encrypted-crash-committed")).toBe("durable-after-process-exit");
      expect(recovered.readMeta("encrypted-crash-uncommitted")).toBeUndefined();
      recovered.close();
    } finally {
      key.fill(0);
    }
  });

  it("keeps encrypted migration snapshots encrypted and readable with the same key", async () => {
    const path = join(dir, "core.db");
    const key = randomBytes(32);
    const initial = SqliteStorage.open({ path, snapshotDir: dir, encryptionKey: key });
    initial.writeMeta("snapshot-secret", "must remain encrypted");
    initial.close();

    const { CORE_DB_MIGRATIONS } = await import("./migrations.js");
    const next: Migration = {
      version: LATEST_CORE_DB_VERSION + 1,
      description: "encrypted snapshot test",
      up: "CREATE TABLE encrypted_snapshot_test (value TEXT) STRICT;",
    };
    const migrated = SqliteStorage.open({
      path,
      snapshotDir: dir,
      encryptionKey: key,
      migrations: [...CORE_DB_MIGRATIONS, next],
    });
    expect(migrated.schemaVersion()).toBe(next.version);
    migrated.close();

    const snapshotName = readdirSync(dir).find((file) => file.includes(`pre-migration-v${LATEST_CORE_DB_VERSION}`));
    expect(snapshotName).toBeDefined();
    const snapshotPath = join(dir, snapshotName!);
    expect(() => SqliteStorage.open({ path: snapshotPath, snapshotDir: dir })).toThrow();

    const snapshot = SqliteStorage.open({
      path: snapshotPath,
      snapshotDir: dir,
      encryptionKey: key,
    });
    expect(snapshot.readMeta("snapshot-secret")).toBe("must remain encrypted");
    expect(snapshot.schemaVersion()).toBe(LATEST_CORE_DB_VERSION);
    snapshot.close();
    key.fill(0);
  });
});

describe("SqliteStorage: migrations (Day-One Contract #6)", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "kos-mig-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  const v2: Migration = { version: LATEST_CORE_DB_VERSION + 1, description: "test", up: "CREATE TABLE extra (x TEXT) STRICT;" };

  it("backfills lifecycle HLC when upgrading an existing version-one workspace", () => {
    const path = join(dir, "core.db");
    // Create a genuine v1 database without opening it through the current
    // adapter, whose prepared statements require the v2 lifecycle column.
    const old = new Database(path);
    old.pragma("journal_mode = WAL");
    old.pragma("foreign_keys = ON");
    old.exec("BEGIN");
    try {
      old.exec(CORE_DB_MIGRATIONS.find((migration) => migration.version === 1)!.up);
      old.pragma("user_version = 1");
      old.exec("COMMIT");
    } catch (error) {
      old.exec("ROLLBACK");
      old.close();
      throw error;
    }
    old.exec(`
      BEGIN;
      INSERT INTO items (id, workspace_id, kind, head_version_id, created_hlc)
        VALUES ('item-1', 'workspace-1', 'note', 'version-1', 'created-hlc');
      INSERT INTO item_versions (id, item_id, workspace_id, content_hash, body_ref, author_device_id, hlc)
        VALUES ('version-1', 'item-1', 'workspace-1', 'hash', '{}', 'device-1', 'created-hlc');
      COMMIT;
    `);
    old.close();

    const upgraded = SqliteStorage.open({ path, snapshotDir: dir });
    expect(upgraded.schemaVersion()).toBe(LATEST_CORE_DB_VERSION);
    expect(upgraded.getItem("item-1")?.lifecycleHlc).toBe("created-hlc");
    expect(upgraded.getItem("item-1")?.deletedHlc).toBeNull();
    upgraded.close();
  });

  it("creates the latest schema on a fresh database without a snapshot", () => {
    const path = join(dir, "core.db");
    const s = SqliteStorage.open({ path, snapshotDir: dir });
    expect(s.schemaVersion()).toBe(LATEST_CORE_DB_VERSION);
    s.close();
    expect(readdirSync(dir).filter((f) => f.includes("pre-migration"))).toEqual([]);
  });

  it("snapshots an existing database before migrating it, and keeps its data", async () => {
    const path = join(dir, "core.db");
    const first = SqliteStorage.open({ path, snapshotDir: dir });
    first.writeMeta("hello", "world");
    first.close();

    const migrated = SqliteStorage.open({ path, snapshotDir: dir, migrations: [...(await import("./migrations.js")).CORE_DB_MIGRATIONS, v2] });
    expect(migrated.schemaVersion()).toBe(v2.version);
    expect(migrated.readMeta("hello")).toBe("world");
    migrated.close();

    const snaps = readdirSync(dir).filter((f) => f.includes(`pre-migration-v${LATEST_CORE_DB_VERSION}`));
    expect(snaps).toHaveLength(1);
    const snap = SqliteStorage.open({ path: join(dir, snaps[0] as string), snapshotDir: dir });
    expect(snap.readMeta("hello")).toBe("world");
    expect(snap.schemaVersion()).toBe(LATEST_CORE_DB_VERSION);
    snap.close();
  });

  it("rolls a failed migration back and leaves the version unchanged", async () => {
    const path = join(dir, "core.db");
    SqliteStorage.open({ path, snapshotDir: dir }).close();
    const bad: Migration = { version: LATEST_CORE_DB_VERSION + 1, description: "bad", up: "CREATE TABLE ok (x TEXT) STRICT; THIS IS NOT SQL;" };
    const { CORE_DB_MIGRATIONS } = await import("./migrations.js");
    expect(() => SqliteStorage.open({ path, snapshotDir: dir, migrations: [...CORE_DB_MIGRATIONS, bad] })).toThrow(new RegExp("Migration " + (LATEST_CORE_DB_VERSION + 1)));
    const again = SqliteStorage.open({ path, snapshotDir: dir });
    expect(again.schemaVersion()).toBe(LATEST_CORE_DB_VERSION);
    expect(() => again.unsafeRawHandle().prepare("SELECT * FROM ok").all()).toThrow();
    again.close();
  });

  it("refuses a database that is newer than the app instead of downgrading it", async () => {
    const path = join(dir, "core.db");
    const { CORE_DB_MIGRATIONS } = await import("./migrations.js");
    SqliteStorage.open({ path, snapshotDir: dir, migrations: [...CORE_DB_MIGRATIONS, v2] }).close();
    expect(() => SqliteStorage.open({ path, snapshotDir: dir })).toThrow(/newer than this app/);
  });

  it("persists data across reopen (WAL)", () => {
    const path = join(dir, "core.db");
    const a = SqliteStorage.open({ path, snapshotDir: dir });
    a.writeMeta("k", "v");
    a.close();
    const b = SqliteStorage.open({ path, snapshotDir: dir });
    expect(b.readMeta("k")).toBe("v");
    b.close();
  });

  it("recovers an uncommitted WAL transaction and retains a committed transaction after abrupt process exit", () => {
    const path = join(dir, "core.db");
    SqliteStorage.open({ path, snapshotDir: dir }).close();

    const databaseModule = import.meta.resolve("better-sqlite3-multiple-ciphers");
    const exitWithoutClosing = (transaction: string) => {
      const script = `
        import Database from ${JSON.stringify(databaseModule)};
        const db = new Database(${JSON.stringify(path)});
        db.pragma("journal_mode = WAL");
        db.pragma("synchronous = FULL");
        ${transaction}
        process.exit(0);
      `;
      const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
        cwd: process.cwd(),
        encoding: "utf8",
        timeout: 15_000,
      });
      if (child.error) throw child.error;
      expect(child.status, child.stderr || child.stdout).toBe(0);
    };

    // WAL frames without a commit marker must not become visible after recovery.
    exitWithoutClosing(`
      db.exec("BEGIN IMMEDIATE");
      db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)").run("crash-uncommitted", "must-rollback");
    `);
    const afterRollback = SqliteStorage.open({ path, snapshotDir: dir });
    expect(afterRollback.readMeta("crash-uncommitted")).toBeUndefined();
    afterRollback.close();

    // A FULL-synchronous commit must survive process death even without db.close().
    exitWithoutClosing(`
      db.exec("BEGIN IMMEDIATE");
      db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)").run("crash-committed", "durable");
      db.exec("COMMIT");
    `);
    const walPath = path + "-wal";
    expect(existsSync(walPath)).toBe(true);
    expect(statSync(walPath).size).toBeGreaterThan(0);

    const recovered = SqliteStorage.open({ path, snapshotDir: dir });
    expect(recovered.readMeta("crash-committed")).toBe("durable");
    expect(recovered.readMeta("crash-uncommitted")).toBeUndefined();
    recovered.close();
  });
});

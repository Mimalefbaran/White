import { describe, expect, it } from "vitest";
import {
  createHlcClock,
  createUuidV7Generator,
  fold,
  hashNoteBody,
  emptyDoc,
  type DomainEvent,
  type NoteBody,
} from "@kos/domain";
import type { StoragePort } from "../storage.js";

/** Builds events for contract tests without any I/O. */
function builder() {
  let t = 1_800_000_000_000;
  const nowMs = () => t++;
  const randomBytes = (n: number) => {
    const b = new Uint8Array(n);
    for (let i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256);
    return b;
  };
  const newId = createUuidV7Generator({ nowMs, randomBytes });
  const workspaceId = newId();
  const deviceId = newId();
  const clock = createHlcClock(deviceId, nowMs);

  const version = (title: string, parent: string | null) => {
    const body: NoteBody = { schema: 1, title, doc: emptyDoc() };
    const { bodyRef, contentHash } = hashNoteBody(body);
    return { versionId: newId(), contentHash, bodyRef, parentVersionId: parent };
  };
  const created = (title = "Untitled"): DomainEvent => {
    const v = version(title, null);
    return {
      eventId: newId(), workspaceId, deviceId, hlc: clock.tick(), actor: "user",
      type: "item.created", schemaVersion: 1,
      payload: { itemId: newId(), kind: "note", version: v },
    };
  };
  const added = (itemId: string, parent: string, title: string, hlc = clock.tick()): DomainEvent => ({
    eventId: newId(), workspaceId, deviceId, hlc, actor: "user",
    type: "item.version_added", schemaVersion: 1,
    payload: { itemId, version: version(title, parent) },
  });
  return { newId, clock, workspaceId, deviceId, created, added };
}

/**
 * Contract test-suite for StoragePort. Every adapter must pass it
 * (architecture §3.1: "contract tests every adapter must pass").
 */
export function storageContract(name: string, make: () => StoragePort): void {
  describe(`StoragePort contract: ${name}`, () => {
    it("round-trips meta values", () => {
      const s = make();
      expect(s.readMeta("x")).toBeUndefined();
      s.writeMeta("x", "1");
      s.writeMeta("x", "2");
      expect(s.readMeta("x")).toBe("2");
      s.close();
    });

    it("stores binary content once under a stable BLAKE3 key", () => {
      const s = make();
      const bytes = new Uint8Array([0, 1, 2, 127, 255]);
      const firstHash = s.putBlob(bytes, "image/webp");
      const secondHash = s.putBlob(new Uint8Array(bytes), "image/webp");

      expect(firstHash).toMatch(/^[0-9a-f]{64}$/);
      expect(secondHash).toBe(firstHash);
      expect(s.getBlob(firstHash)).toEqual({ mediaType: "image/webp", bytes });
      expect(s.getBlob("0".repeat(64))).toBeUndefined();
      s.close();
    });

    it("projects item.created into an item with its first version as head", () => {
      const s = make(); const b = builder();
      const e = b.created("A");
      expect(s.commit([e])).toEqual({ appended: 1, duplicates: 0 });
      const payload = (e as Extract<DomainEvent, { type: "item.created" }>).payload;
      const item = s.getItem(payload.itemId)!;
      expect(item.headVersionId).toBe(payload.version.versionId);
      expect(item.workspaceId).toBe(b.workspaceId);
      expect(item.deletedHlc).toBeNull();
      expect(item.lifecycleHlc).toBe(e.hlc);
      expect(s.getVersion(payload.version.versionId)?.contentHash).toBe(payload.version.contentHash);
      expect(s.listItems().map((i) => i.id)).toEqual([payload.itemId]);
      s.close();
    });

    it("projects item.deleted to a tombstone without deleting source history", () => {
      const s = make(); const b = builder();
      const created = b.created("To delete") as Extract<DomainEvent, { type: "item.created" }>;
      s.commit([created]);
      const deleted: DomainEvent = {
        eventId: b.newId(),
        workspaceId: b.workspaceId,
        deviceId: b.deviceId,
        hlc: b.clock.tick(),
        actor: "user",
        type: "item.deleted",
        schemaVersion: 1,
        payload: { itemId: created.payload.itemId },
      };

      expect(s.commit([deleted])).toEqual({ appended: 1, duplicates: 0 });
      expect(s.getItem(created.payload.itemId)?.deletedHlc).toBe(deleted.hlc);
      expect(s.listVersions(created.payload.itemId)).toHaveLength(1);

      const restored: DomainEvent = {
        eventId: b.newId(),
        workspaceId: b.workspaceId,
        deviceId: b.deviceId,
        hlc: b.clock.tick(),
        actor: "user",
        type: "item.restored",
        schemaVersion: 1,
        payload: { itemId: created.payload.itemId },
      };
      expect(s.commit([restored])).toEqual({ appended: 1, duplicates: 0 });

      // A newly-delivered event carrying the older delete HLC must not undo restore.
      const staleDelete: DomainEvent = { ...deleted, eventId: b.newId() };
      expect(s.commit([staleDelete])).toEqual({ appended: 1, duplicates: 0 });
      expect(s.getItem(created.payload.itemId)?.deletedHlc).toBeNull();
      expect(s.getItem(created.payload.itemId)?.lifecycleHlc).toBe(restored.hlc);
      expect(s.listVersions(created.payload.itemId)).toHaveLength(1);
      expect(s.readEvents(0).map((event) => event.type)).toEqual([
        "item.created", "item.deleted", "item.restored", "item.deleted",
      ]);
      expect(s.commit([deleted])).toEqual({ appended: 0, duplicates: 1 });
      s.close();
    });

    it("moves the head to the version with the greatest HLC", () => {
      const s = make(); const b = builder();
      const c = b.created() as Extract<DomainEvent, { type: "item.created" }>;
      const v2 = b.added(c.payload.itemId, c.payload.version.versionId, "B") as Extract<DomainEvent, { type: "item.version_added" }>;
      s.commit([c, v2]);
      expect(s.getItem(c.payload.itemId)!.headVersionId).toBe(v2.payload.version.versionId);
      expect(s.listVersions(c.payload.itemId)).toHaveLength(2);
      s.close();
    });

    it("keeps the head when an older concurrent version arrives later (last-writer-wins)", () => {
      const s = make(); const b = builder();
      const c = b.created() as Extract<DomainEvent, { type: "item.created" }>;
      // `older` is issued first (smaller HLC) but delivered after `newer`.
      const older = b.added(c.payload.itemId, c.payload.version.versionId, "old") as Extract<DomainEvent, { type: "item.version_added" }>;
      const newer = b.added(c.payload.itemId, c.payload.version.versionId, "new") as Extract<DomainEvent, { type: "item.version_added" }>;
      expect(older.hlc < newer.hlc).toBe(true);
      s.commit([c, newer]);
      s.commit([older]);
      expect(s.getItem(c.payload.itemId)!.headVersionId).toBe(newer.payload.version.versionId);
      expect(s.listVersions(c.payload.itemId)).toHaveLength(3);
      s.close();
    });

    it("rejects a version whose parent belongs to another item atomically", () => {
      const s = make(); const b = builder();
      const first = b.created("First") as Extract<DomainEvent, { type: "item.created" }>;
      const second = b.created("Second") as Extract<DomainEvent, { type: "item.created" }>;
      const crossItemChild = b.added(
        first.payload.itemId,
        second.payload.version.versionId,
        "Invalid child",
      );

      expect(() => s.commit([first, second, crossItemChild])).toThrow(/Cross-item version parent/);
      expect(s.readEvents(0)).toHaveLength(0);
      expect(s.listItems()).toHaveLength(0);

      expect(s.commit([first, second])).toEqual({ appended: 2, duplicates: 0 });
      s.close();
    });

    it("rejects a created root version that declares a parent", () => {
      const s = make(); const b = builder();
      const root = b.created("Root") as Extract<DomainEvent, { type: "item.created" }>;
      const invalid: DomainEvent = {
        ...root,
        payload: {
          ...root.payload,
          version: { ...root.payload.version, parentVersionId: b.newId() },
        },
      };

      expect(() => s.commit([invalid])).toThrow(/root version/);
      expect(s.readEvents(0)).toHaveLength(0);
      expect(s.listItems()).toHaveLength(0);
      expect(s.commit([root])).toEqual({ appended: 1, duplicates: 0 });
      s.close();
    });

    it("is idempotent only for an identical eventId and rejects conflicting reuse atomically", () => {
      const s = make(); const b = builder();
      const e = b.created();
      const collision: DomainEvent = { ...e, actor: "different-actor" };

      // Both records are in one transaction: rejecting the second must roll
      // back the first so the batch can never be partially accepted.
      expect(() => s.commit([e, collision])).toThrow(/Conflicting eventId/);
      expect(s.readEvents(0)).toHaveLength(0);
      expect(s.listItems()).toHaveLength(0);

      expect(s.commit([e])).toEqual({ appended: 1, duplicates: 0 });
      expect(s.commit([e])).toEqual({ appended: 0, duplicates: 1 });
      expect(s.readEvents(0)).toHaveLength(1);
      s.close();
    });

    it("rejects conflicting item identity reuse atomically", () => {
      const s = make(); const b = builder();
      const first = b.created("First") as Extract<DomainEvent, { type: "item.created" }>;
      const second = b.created("Second") as Extract<DomainEvent, { type: "item.created" }>;
      const collision: DomainEvent = {
        ...second,
        payload: { ...second.payload, itemId: first.payload.itemId },
      };

      expect(() => s.commit([first, collision])).toThrow();
      expect(s.readEvents(0)).toHaveLength(0);
      expect(s.listItems()).toHaveLength(0);
      expect(s.listVersions(first.payload.itemId)).toHaveLength(0);

      expect(s.commit([first])).toEqual({ appended: 1, duplicates: 0 });
      s.close();
    });

    it("rejects conflicting version identity reuse atomically", () => {
      const s = make(); const b = builder();
      const first = b.created("First") as Extract<DomainEvent, { type: "item.created" }>;
      const second = b.created("Second") as Extract<DomainEvent, { type: "item.created" }>;
      const collision: DomainEvent = {
        ...second,
        payload: {
          ...second.payload,
          version: {
            ...second.payload.version,
            versionId: first.payload.version.versionId,
          },
        },
      };

      expect(() => s.commit([first, collision])).toThrow();
      expect(s.readEvents(0)).toHaveLength(0);
      expect(s.listItems()).toHaveLength(0);
      expect(s.getVersion(first.payload.version.versionId)).toBeUndefined();

      expect(s.commit([first])).toEqual({ appended: 1, duplicates: 0 });
      s.close();
    });

    it("stages remote events idempotently and acknowledges them atomically with projection", () => {
      const s = make(); const b = builder();
      const event = b.created("Inbox");
      const collision: DomainEvent = { ...event, actor: "different-actor" };

      expect(s.stageRemoteEvents([event])).toEqual({ committedDuplicates: 0, rejectedDuplicates: 0 });
      expect(s.stageRemoteEvents([event])).toEqual({ committedDuplicates: 0, rejectedDuplicates: 0 });
      expect(s.readPendingRemoteEvents()).toEqual([event]);
      expect(() => s.stageRemoteEvents([collision])).toThrow(/Conflicting pending eventId/);
      expect(s.readPendingRemoteEvents()).toEqual([event]);

      expect(s.commitPendingEvents([event])).toEqual({ appended: 1, duplicates: 0 });
      expect(s.readPendingRemoteEvents()).toEqual([]);
      expect(s.readEvents(0).map((stored) => stored.eventId)).toEqual([event.eventId]);
      expect(s.stageRemoteEvents([event])).toEqual({ committedDuplicates: 1, rejectedDuplicates: 0 });
      s.close();
    });

    it("quarantines staged events durably without allowing them back into the inbox", () => {
      const s = make(); const b = builder();
      const event = b.created("Rejected");
      const reason = "causal parent cycle";
      s.stageRemoteEvents([event]);

      expect(s.rejectPendingRemoteEvents([{ eventId: event.eventId, reason }])).toBe(1);
      expect(s.readPendingRemoteEvents()).toEqual([]);
      const rejected = s.readRejectedRemoteEvents();
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.event).toEqual(event);
      expect(rejected[0]?.reason).toBe(reason);
      expect(rejected[0]?.rejectedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(s.maxHlc()).toBe(event.hlc);

      expect(s.stageRemoteEvents([event])).toEqual({
        committedDuplicates: 0,
        rejectedDuplicates: 1,
      });
      expect(s.readPendingRemoteEvents()).toEqual([]);
      expect(s.readRejectedRemoteEvents()).toHaveLength(1);
      expect(() => s.rejectPendingRemoteEvents([{ eventId: b.newId(), reason }]))
        .toThrow(/not staged/);

      s.recordRejectedRemoteEventReview(event.eventId, b.deviceId, "Upstream owner notified.");
      const reviews = s.readRejectedRemoteEventReviews();
      expect(reviews).toHaveLength(1);
      expect(reviews[0]).toMatchObject({
        eventId: event.eventId,
        reviewedByDeviceId: b.deviceId,
        note: "Upstream owner notified.",
      });
      expect(reviews[0]?.reviewedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(() => s.recordRejectedRemoteEventReview(event.eventId, b.deviceId, "Overwrite"))
        .toThrow(/already reviewed/);
      expect(() => s.recordRejectedRemoteEventReview(b.newId(), b.deviceId))
        .toThrow(/not found/);
      expect(s.readRejectedRemoteEvents()[0]?.event).toEqual(event);
      s.close();
    });

    it("commits corrective versions as new immutable events with one recovery per rejected source", () => {
      const s = make(); const b = builder();
      const created = b.created("Original") as Extract<DomainEvent, { type: "item.created" }>;
      s.commit([created]);
      const sourceRejectedEventId = b.newId();
      const sourceVersionId = b.newId();
      const recovered: DomainEvent = {
        eventId: b.newId(),
        workspaceId: b.workspaceId,
        deviceId: b.deviceId,
        hlc: b.clock.tick(),
        actor: "user",
        type: "item.version_recovered",
        schemaVersion: 1,
        payload: {
          itemId: created.payload.itemId,
          sourceRejectedEventId,
          sourceVersionId,
          version: {
            versionId: b.newId(),
            contentHash: "recovered-hash",
            bodyRef: "{}",
            parentVersionId: created.payload.version.versionId,
          },
        },
      };

      expect(s.commit([recovered])).toEqual({ appended: 1, duplicates: 0 });
      expect(s.listRecoveredRemoteEvents(sourceRejectedEventId)).toMatchObject([{
        sourceRejectedEventId,
        recoveryEventId: recovered.eventId,
        itemId: created.payload.itemId,
        sourceVersionId,
        versionId: recovered.payload.version.versionId,
        parentVersionId: created.payload.version.versionId,
        hlc: recovered.hlc,
      }]);
      expect(s.listVersions(created.payload.itemId)).toHaveLength(2);
      expect(s.commit([recovered])).toEqual({ appended: 0, duplicates: 1 });

      // Independent devices can create different corrected branches for the
      // same rejected source. Both are retained and converge via HLC ordering.
      const concurrentRecovery: DomainEvent = {
        ...recovered,
        eventId: b.newId(),
        hlc: b.clock.tick(),
        payload: {
          ...recovered.payload,
          version: { ...recovered.payload.version, versionId: b.newId() },
        },
      };
      expect(s.commit([concurrentRecovery])).toEqual({ appended: 1, duplicates: 0 });
      expect(s.readEvents(0).map((stored) => stored.eventId))
        .toEqual([created.eventId, recovered.eventId, concurrentRecovery.eventId]);
      expect(s.listRecoveredRemoteEvents(sourceRejectedEventId)).toHaveLength(2);
      expect(s.listVersions(created.payload.itemId)).toHaveLength(3);

      const resolution: DomainEvent = {
        ...recovered,
        eventId: b.newId(),
        hlc: b.clock.tick(),
        payload: {
          ...recovered.payload,
          resolvesRecoveryEventId: recovered.eventId,
          resolutionNote: "Selected after comparing both offline edits",
          version: {
            ...recovered.payload.version,
            versionId: b.newId(),
            parentVersionId: recovered.payload.version.versionId,
          },
        },
      };
      expect(s.commit([resolution])).toEqual({ appended: 1, duplicates: 0 });
      expect(s.listRecoveredRemoteEvents(sourceRejectedEventId)).toMatchObject([
        {},
        {},
        { recoveryEventId: resolution.eventId, resolvesRecoveryEventId: recovered.eventId, resolutionNote: "Selected after comparing both offline edits" },
      ]);
      expect(s.getVersion(resolution.payload.version.versionId)?.parentVersionId)
        .toBe(recovered.payload.version.versionId);
      s.close();
    });

    it("enforces reconciliation provenance and direct-parent invariants atomically", () => {
      const s = make(); const b = builder();
      const first = b.created("First") as Extract<DomainEvent, { type: "item.created" }>;
      const second = b.created("Second") as Extract<DomainEvent, { type: "item.created" }>;
      s.commit([first, second]);

      const sourceRejectedEventId = b.newId();
      const sourceVersionId = b.newId();
      const recovery: Extract<DomainEvent, { type: "item.version_recovered" }> = {
        eventId: b.newId(),
        workspaceId: b.workspaceId,
        deviceId: b.deviceId,
        hlc: b.clock.tick(),
        actor: "user",
        type: "item.version_recovered",
        schemaVersion: 1,
        payload: {
          itemId: first.payload.itemId,
          sourceRejectedEventId,
          sourceVersionId,
          version: {
            versionId: b.newId(),
            contentHash: "recovery-hash",
            bodyRef: "{}",
            parentVersionId: first.payload.version.versionId,
          },
        },
      };
      s.commit([recovery]);

      const makeResolution = (
        itemId: string,
        parentVersionId: string,
        resolvesRecoveryEventId: string,
        eventSourceVersionId = sourceVersionId,
      ): Extract<DomainEvent, { type: "item.version_recovered" }> => ({
        ...recovery,
        eventId: b.newId(),
        hlc: b.clock.tick(),
        payload: {
          ...recovery.payload,
          itemId,
          sourceVersionId: eventSourceVersionId,
          resolvesRecoveryEventId,
          version: {
            ...recovery.payload.version,
            versionId: b.newId(),
            parentVersionId,
          },
        },
      });

      const crossItem = makeResolution(
        second.payload.itemId,
        second.payload.version.versionId,
        recovery.eventId,
      );
      expect(() => s.commit([crossItem])).toThrow(/same source event and item/);
      expect(s.getEventById(crossItem.eventId)).toBeUndefined();
      expect(s.getVersion(crossItem.payload.version.versionId)).toBeUndefined();

      const wrongParent = makeResolution(
        first.payload.itemId,
        first.payload.version.versionId,
        recovery.eventId,
        sourceVersionId,
      );
      expect(() => s.commit([wrongParent])).toThrow(/direct child/);
      expect(s.getEventById(wrongParent.eventId)).toBeUndefined();
      expect(s.getRecoveredRemoteEvent(recovery.eventId)).toMatchObject({
        recoveryEventId: recovery.eventId,
        sourceRejectedEventId,
        itemId: first.payload.itemId,
        sourceVersionId,
        versionId: recovery.payload.version.versionId,
      });

      const valid = makeResolution(
        first.payload.itemId,
        recovery.payload.version.versionId,
        recovery.eventId,
      );
      expect(s.commit([valid])).toEqual({ appended: 1, duplicates: 0 });
      expect(s.getEventById(valid.eventId)).toEqual(valid);
      expect(s.getRecoveredRemoteEvent(valid.eventId)).toMatchObject({
        recoveryEventId: valid.eventId,
        resolvesRecoveryEventId: recovery.eventId,
      });

      const nestedResolution = makeResolution(
        first.payload.itemId,
        valid.payload.version.versionId,
        valid.eventId,
      );
      expect(() => s.commit([nestedResolution])).toThrow(/same source event and item/);
      expect(s.getEventById(nestedResolution.eventId)).toBeUndefined();
      expect(s.listVersions(first.payload.itemId)).toHaveLength(3);
      expect(s.readEvents(0).map((event) => event.eventId)).toEqual([
        first.eventId, second.eventId, recovery.eventId, valid.eventId,
      ]);
      s.close();
    });

    it("keeps staged events when a pending commit fails atomically", () => {
      const s = make(); const b = builder();
      const good = b.created("Good");
      const orphan = b.added(b.newId(), b.newId(), "Orphan");
      s.stageRemoteEvents([good, orphan]);

      expect(() => s.commitPendingEvents([good, orphan])).toThrow();
      expect(s.readEvents(0)).toHaveLength(0);
      expect(s.listItems()).toHaveLength(0);
      expect(s.readPendingRemoteEvents()).toHaveLength(2);

      expect(s.commitPendingEvents([good])).toEqual({ appended: 1, duplicates: 0 });
      expect(s.readPendingRemoteEvents()).toEqual([orphan]);
      s.close();
    });

    it("is atomic: a failing batch leaves nothing behind", () => {
      const s = make(); const b = builder();
      const good = b.created();
      const orphan = b.added(b.newId(), b.newId(), "orphan"); // item does not exist
      expect(() => s.commit([good, orphan])).toThrow();
      expect(s.readEvents(0)).toHaveLength(0);
      expect(s.listItems()).toHaveLength(0);
      s.close();
    });

    it("returns events in append order and supports paging by seq", () => {
      const s = make(); const b = builder();
      const c = b.created() as Extract<DomainEvent, { type: "item.created" }>;
      const v2 = b.added(c.payload.itemId, c.payload.version.versionId, "B");
      s.commit([c, v2]);
      const all = s.readEvents(0);
      expect(all.map((e) => e.eventId)).toEqual([c.eventId, v2.eventId]);
      expect(all[0]!.seq).toBeLessThan(all[1]!.seq);
      expect(s.readEvents(all[0]!.seq).map((e) => e.eventId)).toEqual([v2.eventId]);
      expect(s.readEvents(0, 1)).toHaveLength(1);
      expect(s.maxHlc()).toBe(v2.hlc);
      s.close();
    });

    it("stays equal to fold(events) (Day-One Contract #5)", () => {
      const s = make(); const b = builder();
      const c = b.created() as Extract<DomainEvent, { type: "item.created" }>;
      const v2 = b.added(c.payload.itemId, c.payload.version.versionId, "B") as Extract<DomainEvent, { type: "item.version_added" }>;
      const v3 = b.added(c.payload.itemId, v2.payload.version.versionId, "C");
      s.commit([c]); s.commit([v2, v3]);
      const live = s.listItems().map((i) => ({ ...i, versions: s.listVersions(i.id).map((v) => v.id) }));
      const folded = Object.values(fold(s.readEvents(0)).items).map((i) => ({
        id: i.id, workspaceId: i.workspaceId, kind: i.kind, headVersionId: i.headVersionId,
        createdHlc: i.createdHlc, lifecycleHlc: i.lifecycleHlc, deletedHlc: i.deletedHlc,
        versions: Object.values(i.versions).sort((x, y) => (x.hlc < y.hlc ? -1 : 1)).map((v) => v.id),
      }));
      expect(live).toEqual(folded);
      s.close();
    });
  });
}

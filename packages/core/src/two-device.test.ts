import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSystemIdPort } from "@kos/adapters-desktop";
import { createHlcClock, hashNoteBody, type DomainEvent, type NotePageImage, type PMNode } from "@kos/domain";
import { fakeClock, openReplica } from "./test-helpers.js";

const doc = (text: string): PMNode => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

/** A fake in-memory relay: it only moves event batches between replicas. */
function exchange(a: ReturnType<typeof openReplica>, b: ReturnType<typeof openReplica>) {
  const fromA = a.core.replication.exportEvents(0);
  const fromB = b.core.replication.exportEvents(0);
  b.core.replication.applyRemote(fromA);
  a.core.replication.applyRemote(fromB);
}

const snapshotOf = (r: ReturnType<typeof openReplica>) =>
  r.storage.listItems().map((i) => ({
    id: i.id, head: i.headVersionId, created: i.createdHlc,
    lifecycle: i.lifecycleHlc, deleted: i.deletedHlc,
    versions: r.storage.listVersions(i.id).map((v) => [v.id, v.contentHash, v.hlc, v.parentVersionId]),
  }));

describe("two-device convergence (Day-One Contract: two-device test)", () => {
  it("two replicas that create and edit offline converge after exchanging events", () => {
    const a = openReplica({ clock: fakeClock(1_800_000_000_000) });
    const b = openReplica({ clock: fakeClock(1_800_000_000_017), joinWorkspaceId: a.core.workspaceId });
    expect(b.core.workspaceId).toBe(a.core.workspaceId);
    expect(b.core.deviceId).not.toBe(a.core.deviceId);

    // Shared starting point.
    const shared = a.core.capture.createNote({ title: "Shared", doc: doc("base") });
    b.core.replication.applyRemote(a.core.replication.exportEvents(0));

    // Offline: both devices edit the same note and each creates a new one.
    a.core.capture.saveNote(shared.id, { title: "Shared", doc: doc("edit from A") });
    b.core.capture.saveNote(shared.id, { title: "Shared", doc: doc("edit from B") });
    const onlyA = a.core.capture.createNote({ title: "Only A", doc: doc("a") });
    const onlyB = b.core.capture.createNote({ title: "Only B", doc: doc("b") });

    exchange(a, b);

    expect(snapshotOf(a)).toEqual(snapshotOf(b));
    expect(a.core.capture.getNote(onlyB.id)!.title).toBe("Only B");
    expect(b.core.capture.getNote(onlyA.id)!.title).toBe("Only A");
    // Concurrent edits resolve to one head, and no version is lost.
    expect(a.core.capture.getNote(shared.id)!.versionId).toBe(b.core.capture.getNote(shared.id)!.versionId);
    expect(a.storage.listVersions(shared.id)).toHaveLength(3);
  });

  it("exports domain events without adapter-local sequence metadata", () => {
    const replica = openReplica();
    replica.core.capture.createNote({ title: "Transport event", doc: doc("body") });
    const [event] = replica.core.replication.exportEvents(0);
    expect(event).toBeDefined();
    expect(event).not.toHaveProperty("seq");
  });

  it("persists out-of-order dependencies in the inbox and replays them after restart", () => {
    const directory = mkdtempSync(join(tmpdir(), "kos-replication-inbox-"));
    const databasePath = join(directory, "replica.db");
    const a = openReplica({ clock: fakeClock(1_800_000_000_000) });
    let receiver: ReturnType<typeof openReplica> | undefined;

    try {
      const note = a.core.capture.createNote({ title: "Before", doc: doc("initial") });
      a.core.capture.saveNote(note.id, { title: "After", doc: doc("edited") });
      a.core.capture.deleteNote(note.id);
      a.core.capture.restoreNote(note.id);
      const events = a.core.replication.exportEvents(0);
      const deferred = events.slice(1);

      receiver = openReplica({
        path: databasePath,
        snapshotDir: directory,
        clock: fakeClock(1_800_000_000_017),
        joinWorkspaceId: a.core.workspaceId,
      });
      expect(receiver.core.replication.applyRemote([...deferred].reverse())).toEqual({
        appended: 0,
        duplicates: 0,
        pending: 3,
      rejected: 0,
      rejectedDuplicates: 0,
      });
      expect(receiver.storage.readPendingRemoteEvents().map((event) => event.eventId))
        .toEqual(deferred.map((event) => event.eventId));
      expect(receiver.storage.maxHlc()).toBe(events[events.length - 1]!.hlc);

      // A repeated delivery while the dependency is still missing is harmless.
      expect(receiver.core.replication.applyRemote(deferred)).toEqual({
        appended: 0,
        duplicates: 0,
        pending: 3,
      rejected: 0,
      rejectedDuplicates: 0,
      });

      receiver.storage.close();
      receiver = openReplica({
        path: databasePath,
        snapshotDir: directory,
        clock: fakeClock(1_800_000_000_031),
        joinWorkspaceId: a.core.workspaceId,
      });
      expect(receiver.storage.readPendingRemoteEvents()).toHaveLength(3);
      expect(receiver.core.replication.retryPending()).toEqual({
        appended: 0,
        duplicates: 0,
        pending: 3,
      rejected: 0,
      rejectedDuplicates: 0,
      });

      expect(receiver.core.replication.applyRemote([events[0]!])).toEqual({
        appended: 4,
        duplicates: 0,
        pending: 0,
      rejected: 0,
      rejectedDuplicates: 0,
      });
      expect(receiver.storage.readPendingRemoteEvents()).toEqual([]);
      expect(snapshotOf(receiver)).toEqual(snapshotOf(a));
      expect(receiver.core.capture.getNote(note.id)?.title).toBe("After");
      expect(receiver.storage.getItem(note.id)?.deletedHlc).toBeNull();
      expect(receiver.storage.listVersions(note.id)).toHaveLength(2);
    } finally {
      receiver?.storage.close();
      a.storage.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("quarantines closed causal cycles without blocking unrelated events", () => {
    const source = openReplica({ clock: fakeClock(1_800_000_000_000) });
    const receiver = openReplica({
      clock: fakeClock(1_800_000_000_017),
      joinWorkspaceId: source.core.workspaceId,
    });
    const note = source.core.capture.createNote({ title: "Cycle", doc: doc("root") });
    source.core.capture.createNote({ title: "Independent", doc: doc("safe") });
    source.core.capture.saveNote(note.id, { title: "Cycle A", doc: doc("a") });
    source.core.capture.saveNote(note.id, { title: "Cycle B", doc: doc("b") });
    source.core.capture.saveNote(note.id, { title: "Cycle C", doc: doc("c") });

    const stored = source.storage.readEvents(0);
    const created = stored[0] as Extract<DomainEvent, { type: "item.created" }>;
    const firstEdit = stored[2] as Extract<DomainEvent, { type: "item.version_added" }>;
    const secondEdit = stored[3] as Extract<DomainEvent, { type: "item.version_added" }>;
    const dependentEdit = stored[4] as Extract<DomainEvent, { type: "item.version_added" }>;
    const cyclicFirst: DomainEvent = {
      ...firstEdit,
      payload: {
        ...firstEdit.payload,
        version: {
          ...firstEdit.payload.version,
          parentVersionId: secondEdit.payload.version.versionId,
        },
      },
    };
    const cyclicSecond: DomainEvent = {
      ...secondEdit,
      payload: {
        ...secondEdit.payload,
        version: {
          ...secondEdit.payload.version,
          parentVersionId: firstEdit.payload.version.versionId,
        },
      },
    };

    expect(receiver.core.replication.applyRemote([
      cyclicSecond,
      created,
      stored[1] as DomainEvent,
      cyclicFirst,
    ])).toEqual({
      appended: 2,
      duplicates: 0,
      pending: 0,
      rejected: 2,
      rejectedDuplicates: 0,
    });
    expect(receiver.core.replication.listRejected()).toHaveLength(2);
    expect(receiver.core.replication.listRejected().every((entry) =>
      /causal parent cycle/.test(entry.reason),
    )).toBe(true);
    const diagnostics = receiver.core.replication.getDiagnostics();
    expect(diagnostics.pendingCount).toBe(0);
    expect(diagnostics.rejected).toHaveLength(2);
    expect(diagnostics.rejected[0]).toHaveProperty("eventType", "item.version_added");
    expect(diagnostics.rejected[0]).not.toHaveProperty("payload");
    expect(diagnostics.rejected[0]).not.toHaveProperty("event");
    expect(receiver.core.capture.getNote(note.id)?.title).toBe("Cycle");
    expect(receiver.core.capture.listNoteIds()).toHaveLength(2);
    expect(receiver.storage.readPendingRemoteEvents()).toEqual([]);

    // A later child delivery must also be rejected when its parent was
    // quarantined in an earlier batch; it must not become a permanent orphan.
    expect(receiver.core.replication.applyRemote([dependentEdit])).toEqual({
      appended: 0,
      duplicates: 0,
      pending: 0,
      rejected: 1,
      rejectedDuplicates: 0,
    });
    expect(receiver.core.replication.listRejected()).toHaveLength(3);
    expect(receiver.core.replication.listRejected().find((entry) =>
      entry.event.eventId === dependentEdit.eventId,
    )?.reason).toMatch(/previously quarantined/);

    const originalRejectedEvent = receiver.core.replication.listRejected()
      .find((entry) => entry.event.eventId === dependentEdit.eventId)?.event;
    receiver.core.replication.markRejectedReviewed(
      dependentEdit.eventId,
      "Source device confirmed the dependency chain is invalid.",
    );
    const reviewed = receiver.core.replication.getDiagnostics().rejected
      .find((entry) => entry.eventId === dependentEdit.eventId);
    expect(reviewed?.review).toMatchObject({
      reviewedByDeviceId: receiver.core.deviceId,
      note: "Source device confirmed the dependency chain is invalid.",
    });
    expect(reviewed?.review?.reviewedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(receiver.core.replication.listRejected()
      .find((entry) => entry.event.eventId === dependentEdit.eventId)?.event).toEqual(originalRejectedEvent);
    expect(() => receiver.core.replication.markRejectedReviewed(
      dependentEdit.eventId, "Attempt to overwrite the review",
    )).toThrow(/already reviewed/);

    expect(receiver.core.replication.applyRemote([cyclicFirst, cyclicSecond])).toEqual({
      appended: 0,
      duplicates: 0,
      pending: 0,
      rejected: 0,
      rejectedDuplicates: 2,
    });
  });

  it("recovers a quarantined edit through a new replicated version without replaying its source event", () => {
    const source = openReplica({ clock: fakeClock(1_800_000_000_000) });
    const receiver = openReplica({
      clock: fakeClock(1_800_000_000_017),
      joinWorkspaceId: source.core.workspaceId,
    });
    const competingReceiver = openReplica({
      clock: fakeClock(1_800_000_000_023),
      joinWorkspaceId: source.core.workspaceId,
    });
    const destination = openReplica({
      clock: fakeClock(1_800_000_000_031),
      joinWorkspaceId: source.core.workspaceId,
    });

    try {
      const note = source.core.capture.createNote({ title: "Before recovery", doc: doc("root") });
      const longPreviewText = `content to preserve ${Array.from({ length: 420 }, (_, index) => `word${index}`).join(" ")}`;
      source.core.capture.saveNote(note.id, { title: "Recovered content", doc: doc(longPreviewText) });
      const sourceEvents = source.storage.readEvents(0);
      const created = sourceEvents[0] as Extract<DomainEvent, { type: "item.created" }> | undefined;
      const sourceEdit = sourceEvents[1] as Extract<DomainEvent, { type: "item.version_added" }> | undefined;
      if (!created || !sourceEdit) throw new Error("Expected a note create and edit event");
      const quarantinedEdit: DomainEvent = {
        ...sourceEdit,
        payload: {
          ...sourceEdit.payload,
          version: {
            ...sourceEdit.payload.version,
            parentVersionId: sourceEdit.payload.version.versionId,
          },
        },
      };

      expect(receiver.core.replication.applyRemote([created, quarantinedEdit])).toMatchObject({
        appended: 1,
        pending: 0,
        rejected: 1,
      });
      expect(competingReceiver.core.replication.applyRemote([created, quarantinedEdit])).toMatchObject({
        appended: 1,
        pending: 0,
        rejected: 1,
      });
      const originalRejected = receiver.core.replication.listRejected()
        .find((entry) => entry.event.eventId === quarantinedEdit.eventId);
      expect(originalRejected).toBeDefined();
      expect(receiver.core.replication.getDiagnostics().rejected[0]?.recoveryCandidates)
        .toEqual([{ versionId: created.payload.version.versionId, hlc: created.hlc }]);
      expect(competingReceiver.core.replication.getDiagnostics().rejected[0]?.recoveryCandidates)
        .toEqual([{ versionId: created.payload.version.versionId, hlc: created.hlc }]);

      // Two disconnected devices independently create valid new branches.
      const competingRecovery = competingReceiver.core.replication.recoverRejectedVersion(
        quarantinedEdit.eventId,
        created.payload.version.versionId,
      );
      expect(competingRecovery.type).toBe("item.version_recovered");

      const recovery = receiver.core.replication.recoverRejectedVersion(
        quarantinedEdit.eventId,
        created.payload.version.versionId,
      );
      expect(recovery.type).toBe("item.version_recovered");
      if (recovery.type !== "item.version_recovered") throw new Error("Expected a recovery event");
      expect(recovery.payload).toMatchObject({
        itemId: note.id,
        sourceRejectedEventId: quarantinedEdit.eventId,
        sourceVersionId: sourceEdit.payload.version.versionId,
        version: {
          contentHash: sourceEdit.payload.version.contentHash,
          bodyRef: sourceEdit.payload.version.bodyRef,
          parentVersionId: created.payload.version.versionId,
        },
      });
      expect(recovery.payload.version.versionId).not.toBe(sourceEdit.payload.version.versionId);
      expect(receiver.storage.getVersion(sourceEdit.payload.version.versionId)).toBeUndefined();
      expect(receiver.storage.getVersion(recovery.payload.version.versionId)?.bodyRef)
        .toBe(sourceEdit.payload.version.bodyRef);
      expect(receiver.core.capture.getNote(note.id)?.title).toBe("Recovered content");
      expect(receiver.core.replication.listRejected().find((entry) =>
        entry.event.eventId === quarantinedEdit.eventId,
      )?.event).toEqual(originalRejected?.event);
      // Exchange the two independently-created correction events. Both branches
      // remain in history and all replicas choose the same head by HLC.
      receiver.core.replication.applyRemote(competingReceiver.core.replication.exportEvents(0));
      competingReceiver.core.replication.applyRemote(receiver.core.replication.exportEvents(0));

      // Add a third, intentionally edited recovery branch to exercise word-level
      // differences against the immutable quarantined source version.
      const variantClock = createHlcClock(
        competingReceiver.core.deviceId,
        () => 1_800_000_000_100,
        competingReceiver.storage.maxHlc(),
      );
      const variantIds = createSystemIdPort(fakeClock(1_800_000_000_100));
      const variantBody = hashNoteBody({
        schema: 1,
        title: "Recovered amendment",
        doc: doc("content preserved and amended"),
      });
      const variantRecovery: DomainEvent = {
        eventId: variantIds.newId(),
        workspaceId: competingReceiver.core.workspaceId,
        deviceId: competingReceiver.core.deviceId,
        hlc: variantClock.tick(),
        actor: "user",
        type: "item.version_recovered",
        schemaVersion: 1,
        payload: {
          itemId: note.id,
          sourceRejectedEventId: quarantinedEdit.eventId,
          sourceVersionId: sourceEdit.payload.version.versionId,
          version: {
            versionId: variantIds.newId(),
            contentHash: variantBody.contentHash,
            bodyRef: variantBody.bodyRef,
            parentVersionId: created.payload.version.versionId,
          },
        },
      };
      competingReceiver.storage.commit([variantRecovery]);
      receiver.core.replication.applyRemote([variantRecovery]);

      expect(receiver.storage.listVersions(note.id)).toHaveLength(4);
      expect(competingReceiver.storage.listVersions(note.id)).toHaveLength(4);
      expect(snapshotOf(receiver)).toEqual(snapshotOf(competingReceiver));
      const diagnostics = receiver.core.replication.getDiagnostics().rejected[0];
      expect(diagnostics?.sourceVersion).toMatchObject({
        versionId: sourceEdit.payload.version.versionId,
        contentHash: sourceEdit.payload.version.contentHash,
        title: "Recovered content",
        preview: longPreviewText.slice(0, 360),
      });
      const localRecoveries = diagnostics?.recoveries ?? [];
      expect(localRecoveries).toHaveLength(3);
      expect(new Set(localRecoveries.map((entry) => entry.versionId))).toEqual(new Set([
        recovery.payload.version.versionId,
        (competingRecovery as Extract<DomainEvent, { type: "item.version_recovered" }>).payload.version.versionId,
        (variantRecovery as Extract<DomainEvent, { type: "item.version_recovered" }>).payload.version.versionId,
      ]));
      expect(localRecoveries.find((entry) => entry.recoveryEventId === recovery.eventId)?.contentDiff).toMatchObject({
        addedWordCount: 0,
        removedWordCount: 0,
        titleChanged: false,
        isIdentical: true,
        truncated: false,
      });
      const variantDiff = localRecoveries.find((entry) => entry.recoveryEventId === variantRecovery.eventId)?.contentDiff;
      expect(variantDiff).toMatchObject({
        addedWordCount: 3,
        removedWordCount: 399,
        addedPreview: "preserved and amended",
        titleChanged: true,
        isIdentical: false,
        truncated: true,
      });
      expect(variantDiff?.removedPreview.startsWith("to preserve word0 word1")).toBe(true);
      expect(variantDiff?.removedPreview).toHaveLength(240);
      expect(receiver.core.replication.getDiagnostics().rejected[0]?.recoveryCandidates).toEqual([]);
      expect(() => receiver.core.replication.recoverRejectedVersion(
        quarantinedEdit.eventId,
        created.payload.version.versionId,
      )).toThrow(/already has a corrective version/);

      // Select one branch by appending a child version. Both original branches
      // remain immutable and visible as comparison evidence.
      expect(() => receiver.core.replication.resolveRecoveryBranch(
        quarantinedEdit.eventId,
        recovery.eventId,
        "x".repeat(513),
      )).toThrow(/must not exceed 512 characters/);
      const resolutionNote = "Selected after comparing the retained content and hash.";
      const resolved = receiver.core.replication.resolveRecoveryBranch(
        quarantinedEdit.eventId,
        recovery.eventId,
        resolutionNote,
      );
      expect(resolved.type).toBe("item.version_recovered");
      if (resolved.type !== "item.version_recovered") throw new Error("Expected a resolution event");
      expect(resolved.payload.resolvesRecoveryEventId).toBe(recovery.eventId);
      expect(resolved.payload.resolutionNote).toBe(resolutionNote);
      expect(receiver.storage.getVersion(resolved.payload.version.versionId)?.parentVersionId)
        .toBe(recovery.payload.version.versionId);
      const comparison = receiver.core.replication.getDiagnostics().rejected[0]?.recoveries ?? [];
      expect(comparison).toHaveLength(4);
      expect(comparison.find((branch) => branch.recoveryEventId === recovery.eventId)).toMatchObject({
        title: "Recovered content",
        preview: longPreviewText.slice(0, 360),
        contentHash: sourceEdit.payload.version.contentHash,
      });
      expect(comparison.find((branch) => branch.recoveryEventId === recovery.eventId)?.preview)
        .toHaveLength(360);
      expect(comparison.find((branch) => branch.recoveryEventId === recovery.eventId)?.contentDiff?.isIdentical)
        .toBe(true);
      expect(comparison.find((branch) => branch.recoveryEventId === variantRecovery.eventId)?.contentDiff)
        .toMatchObject({ addedWordCount: 3, removedWordCount: 399, titleChanged: true, truncated: true });
      expect(comparison.find((branch) => branch.recoveryEventId === resolved.eventId)).toMatchObject({
        resolvesRecoveryEventId: recovery.eventId,
        resolutionNote,
        isCurrentHead: true,
      });

      // A peer receives the resolution before its parent branch and must keep
      // it pending until that branch arrives.
      expect(destination.core.replication.applyRemote([created]).pending).toBe(0);
      expect(destination.core.replication.applyRemote([resolved]).pending).toBe(1);
      const exchanged = destination.core.replication.applyRemote(receiver.core.replication.exportEvents(0));
      expect(exchanged.pending).toBe(0);
      expect(destination.storage.getVersion(recovery.payload.version.versionId)?.bodyRef)
        .toBe(sourceEdit.payload.version.bodyRef);
      expect(destination.storage.getVersion(resolved.payload.version.versionId)?.parentVersionId)
        .toBe(recovery.payload.version.versionId);
      expect(destination.storage.listRecoveredRemoteEvents(quarantinedEdit.eventId)).toHaveLength(4);
      expect(destination.storage.listRecoveredRemoteEvents(quarantinedEdit.eventId).find(
        (entry) => entry.recoveryEventId === resolved.eventId,
      )?.resolutionNote).toBe(resolutionNote);
      expect(destination.storage.listVersions(note.id)).toHaveLength(5);
      expect(destination.core.capture.getNote(note.id)?.title).toBe("Recovered content");

      // The other independent source device reaches the same version graph.
      competingReceiver.core.replication.applyRemote(receiver.core.replication.exportEvents(0));
      expect(competingReceiver.core.replication.getDiagnostics().rejected[0]?.recoveries.find(
        (entry) => entry.recoveryEventId === resolved.eventId,
      )?.resolutionNote).toBe(resolutionNote);
      expect(snapshotOf(competingReceiver)).toEqual(snapshotOf(receiver));
    } finally {
      source.storage.close();
      receiver.storage.close();
      competingReceiver.storage.close();
      destination.storage.close();
    }
  });

  it("quarantines reconciliation events that target a recovery from another item", () => {
    const source = openReplica({ clock: fakeClock(1_800_000_000_000) });
    const receiver = openReplica({
      clock: fakeClock(1_800_000_000_017),
      joinWorkspaceId: source.core.workspaceId,
    });
    try {
      const first = source.core.capture.createNote({ title: "First", doc: doc("first") });
      const second = source.core.capture.createNote({ title: "Second", doc: doc("second") });
      const roots = source.core.replication.exportEvents(0);
      receiver.core.replication.applyRemote(roots);
      const firstRoot = source.storage.getItem(first.id)!;
      const secondRoot = source.storage.getItem(second.id)!;
      const firstRecoveryId = createSystemIdPort(fakeClock(1_800_000_000_100));
      const firstBody = hashNoteBody({ schema: 1, title: "First recovery", doc: doc("first recovery") });
      const firstRecovery: DomainEvent = {
        eventId: firstRecoveryId.newId(),
        workspaceId: source.core.workspaceId,
        deviceId: source.core.deviceId,
        hlc: createHlcClock(source.core.deviceId, () => 1_800_000_000_100, source.storage.maxHlc()).tick(),
        actor: "user",
        type: "item.version_recovered",
        schemaVersion: 1,
        payload: {
          itemId: first.id,
          sourceRejectedEventId: firstRecoveryId.newId(),
          sourceVersionId: firstRecoveryId.newId(),
          version: {
            versionId: firstRecoveryId.newId(),
            contentHash: firstBody.contentHash,
            bodyRef: firstBody.bodyRef,
            parentVersionId: firstRoot.headVersionId,
          },
        },
      };
      source.storage.commit([firstRecovery]);

      const badIds = createSystemIdPort(fakeClock(1_800_000_000_200));
      const badBody = hashNoteBody({ schema: 1, title: "Cross-item", doc: doc("must not apply") });
      const invalidResolution: DomainEvent = {
        eventId: badIds.newId(),
        workspaceId: source.core.workspaceId,
        deviceId: source.core.deviceId,
        hlc: createHlcClock(source.core.deviceId, () => 1_800_000_000_200, receiver.storage.maxHlc()).tick(),
        actor: "user",
        type: "item.version_recovered",
        schemaVersion: 1,
        payload: {
          itemId: second.id,
          sourceRejectedEventId: firstRecovery.payload.sourceRejectedEventId,
          sourceVersionId: firstRecovery.payload.sourceVersionId,
          resolvesRecoveryEventId: firstRecovery.eventId,
          version: {
            versionId: badIds.newId(),
            contentHash: badBody.contentHash,
            bodyRef: badBody.bodyRef,
            parentVersionId: secondRoot.headVersionId,
          },
        },
      };

      expect(receiver.core.replication.applyRemote([invalidResolution])).toMatchObject({
        appended: 0,
        pending: 1,
        rejected: 0,
      });
      expect(receiver.storage.getVersion(invalidResolution.payload.version.versionId)).toBeUndefined();

      // The event remains retryable while its referenced branch is absent.
      // Once that branch arrives, the mismatch becomes provably permanent.
      expect(receiver.core.replication.applyRemote([firstRecovery])).toMatchObject({
        appended: 1,
        pending: 0,
        rejected: 1,
      });
      expect(receiver.storage.getVersion(firstRecovery.payload.version.versionId)).toBeDefined();
      expect(receiver.storage.getVersion(invalidResolution.payload.version.versionId)).toBeUndefined();
      expect(receiver.core.replication.listRejected().some(
        (entry) => entry.event.eventId === invalidResolution.eventId &&
          /same source event, source version and item/.test(entry.reason),
      )).toBe(true);
    } finally {
      source.storage.close();
      receiver.storage.close();
    }
  });

  it("reorders a reversed remote batch into causal order before projection", () => {
    const a = openReplica({ clock: fakeClock(1_800_000_000_000) });
    const b = openReplica({ clock: fakeClock(1_800_000_000_017), joinWorkspaceId: a.core.workspaceId });
    const note = a.core.capture.createNote({ title: "Before", doc: doc("initial") });
    a.core.capture.saveNote(note.id, { title: "After", doc: doc("edited") });
    a.core.capture.deleteNote(note.id);
    a.core.capture.restoreNote(note.id);

    const events = a.core.replication.exportEvents(0);
    expect(events.map((event) => event.type)).toEqual([
      "item.created", "item.version_added", "item.deleted", "item.restored",
    ]);

    expect(b.core.replication.applyRemote([...events].reverse())).toEqual({
      appended: 4,
      duplicates: 0,
      pending: 0,
    rejected: 0,
    rejectedDuplicates: 0,
    });
    expect(snapshotOf(b)).toEqual(snapshotOf(a));
    expect(b.core.capture.getNote(note.id)?.title).toBe("After");
    expect(b.storage.getItem(note.id)?.deletedHlc).toBeNull();
    expect(b.storage.listVersions(note.id)).toHaveLength(2);
  });

  it("replicates tombstones and converges when deletion races with an offline edit", () => {
    const a = openReplica({ clock: fakeClock(1_800_000_000_000) });
    const b = openReplica({ clock: fakeClock(1_800_000_000_017), joinWorkspaceId: a.core.workspaceId });
    const note = a.core.capture.createNote({ title: "Shared note", doc: doc("original") });

    b.core.replication.applyRemote(a.core.replication.exportEvents(0));
    a.core.capture.deleteNote(note.id);
    b.core.capture.saveNote(note.id, { title: "Concurrent edit", doc: doc("edited offline") });

    exchange(a, b);

    expect(snapshotOf(a)).toEqual(snapshotOf(b));
    expect(a.storage.getItem(note.id)?.deletedHlc).not.toBeNull();
    expect(a.storage.getItem(note.id)?.deletedHlc).toBe(b.storage.getItem(note.id)?.deletedHlc);
    expect(a.core.capture.getNote(note.id)).toBeUndefined();
    expect(b.core.capture.getNote(note.id)).toBeUndefined();
    expect(a.core.capture.listNoteIds()).toEqual([]);
    expect(b.core.capture.listNoteIds()).toEqual([]);
    expect(a.storage.listVersions(note.id)).toHaveLength(2);
  });

  it("replicates note restoration and converges after exchanging lifecycle events", () => {
    const a = openReplica({ clock: fakeClock(1_800_000_000_000) });
    const b = openReplica({ clock: fakeClock(1_800_000_000_017), joinWorkspaceId: a.core.workspaceId });
    const note = a.core.capture.createNote({ title: "Restorable note", doc: doc("kept") });
    b.core.replication.applyRemote(a.core.replication.exportEvents(0));

    a.core.capture.deleteNote(note.id);
    a.core.capture.restoreNote(note.id);
    exchange(a, b);

    expect(snapshotOf(a)).toEqual(snapshotOf(b));
    expect(a.core.capture.getNote(note.id)?.title).toBe("Restorable note");
    expect(b.core.capture.getNote(note.id)?.title).toBe("Restorable note");
    expect(a.storage.getItem(note.id)?.deletedHlc).toBeNull();
    expect(b.storage.getItem(note.id)?.deletedHlc).toBeNull();
    expect(a.storage.getItem(note.id)?.lifecycleHlc).toBe(b.storage.getItem(note.id)?.lifecycleHlc);
  });

  it("transfers image blobs with note events so a second device can open image notes", () => {
    const a = openReplica({ clock: fakeClock(1_800_000_000_000) });
    const b = openReplica({ clock: fakeClock(1_800_000_000_017), joinWorkspaceId: a.core.workspaceId });
    const bytes = new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80]);
    const src = "data:image/webp;base64," + Buffer.from(bytes).toString("base64");
    const image: NotePageImage = {
      id: "shared-image",
      src,
      alt: "shared.webp",
      x: 16,
      y: 24,
      width: 320,
      height: 240,
    };
    const created = a.core.capture.createNote({
      title: "Image note",
      doc: doc("This note has a shared image."),
      images: [image],
    });

    const batch = a.core.replication.exportBatch();
    expect(batch.events).toHaveLength(1);
    expect(batch.blobs).toHaveLength(1);
    const expectedHash = batch.blobs[0]!.hash;

    expect(b.core.replication.applyRemoteBatch(batch)).toEqual({ appended: 1, duplicates: 0, pending: 0, rejected: 0, rejectedDuplicates: 0 });
    const received = b.core.capture.getNote(created.id);
    expect(received?.title).toBe("Image note");
    expect(received?.images).toHaveLength(1);
    expect(received?.images[0]?.src).toBe(src);
    expect(b.storage.getBlob(expectedHash)).toEqual({ mediaType: "image/webp", bytes });

    // Re-delivery is safe and does not create another version or duplicate blob.
    expect(b.core.replication.applyRemoteBatch(batch)).toEqual({ appended: 0, duplicates: 1, pending: 0, rejected: 0, rejectedDuplicates: 0 });
    expect(b.storage.listVersions(created.id)).toHaveLength(1);
  });

  it("rejects a blob with an invalid content hash before applying events", () => {
    const a = openReplica();
    const b = openReplica({ joinWorkspaceId: a.core.workspaceId });
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const src = "data:image/webp;base64," + Buffer.from(bytes).toString("base64");
    a.core.capture.createNote({
      title: "Image note",
      doc: doc("image"),
      images: [{
        id: "hash-test",
        src,
        alt: "hash-test.webp",
        x: 0,
        y: 0,
        width: 320,
        height: 240,
      }],
    });
    const batch = a.core.replication.exportBatch();
    const corrupted = {
      ...batch,
      blobs: batch.blobs.map((blob) => ({ ...blob, bytes: new Uint8Array([9, 9, 9]) })),
    };
    expect(() => b.core.replication.applyRemoteBatch(corrupted)).toThrow(/invalid.*image blob/i);
    expect(b.storage.listItems()).toHaveLength(0);
    expect(b.storage.readEvents(0)).toHaveLength(0);
  });

  it("re-delivering the same batch changes nothing (idempotent)", () => {
    const a = openReplica();
    const b = openReplica({ joinWorkspaceId: a.core.workspaceId });
    a.core.capture.createNote({ title: "x", doc: doc("x") });
    const batch = a.core.replication.exportEvents(0);
    expect(b.core.replication.applyRemote(batch)).toEqual({ appended: 1, duplicates: 0, pending: 0, rejected: 0, rejectedDuplicates: 0 });
    const before = snapshotOf(b);
    expect(b.core.replication.applyRemote(batch)).toEqual({ appended: 0, duplicates: 1, pending: 0, rejected: 0, rejectedDuplicates: 0 });
    expect(snapshotOf(b)).toEqual(before);
  });

  it("refuses events that belong to a different workspace", () => {
    const a = openReplica();
    const stranger = openReplica();
    stranger.core.capture.createNote({ title: "x", doc: doc("x") });
    expect(() => a.core.replication.applyRemote(stranger.core.replication.exportEvents(0))).toThrow(/different workspace/);
    expect(a.storage.listItems()).toHaveLength(0);
  });

  it("rejects a malformed remote event without applying any of the batch", () => {
    const a = openReplica();
    const b = openReplica({ joinWorkspaceId: a.core.workspaceId });
    a.core.capture.createNote({ title: "x", doc: doc("x") });
    const batch = a.core.replication.exportEvents(0);
    const bad = { ...batch[0]!, hlc: "garbage" };
    expect(() => b.core.replication.applyRemote([batch[0]!, bad])).toThrow();
    expect(b.storage.listItems()).toHaveLength(0);
  });
});

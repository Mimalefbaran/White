import { describe, expect, it } from "vitest";
import type { PMNode, RawEvent } from "@kos/domain";
import { fakeClock, openReplica } from "./test-helpers.js";

const doc = (text: string): PMNode => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

/** A fake in-memory relay: it only moves event batches between replicas. */
function exchange(a: ReturnType<typeof openReplica>, b: ReturnType<typeof openReplica>) {
  const fromA = a.core.replication.exportEvents(0) as unknown as RawEvent[];
  const fromB = b.core.replication.exportEvents(0) as unknown as RawEvent[];
  b.core.replication.applyRemote(fromA);
  a.core.replication.applyRemote(fromB);
}

const snapshotOf = (r: ReturnType<typeof openReplica>) =>
  r.storage.listItems().map((i) => ({
    id: i.id, head: i.headVersionId, created: i.createdHlc,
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
    b.core.replication.applyRemote(a.core.replication.exportEvents(0) as unknown as RawEvent[]);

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

  it("re-delivering the same batch changes nothing (idempotent)", () => {
    const a = openReplica();
    const b = openReplica({ joinWorkspaceId: a.core.workspaceId });
    a.core.capture.createNote({ title: "x", doc: doc("x") });
    const batch = a.core.replication.exportEvents(0) as unknown as RawEvent[];
    expect(b.core.replication.applyRemote(batch)).toEqual({ appended: 1, duplicates: 0 });
    const before = snapshotOf(b);
    expect(b.core.replication.applyRemote(batch)).toEqual({ appended: 0, duplicates: 1 });
    expect(snapshotOf(b)).toEqual(before);
  });

  it("refuses events that belong to a different workspace", () => {
    const a = openReplica();
    const stranger = openReplica();
    stranger.core.capture.createNote({ title: "x", doc: doc("x") });
    expect(() => a.core.replication.applyRemote(stranger.core.replication.exportEvents(0) as unknown as RawEvent[])).toThrow(/different workspace/);
    expect(a.storage.listItems()).toHaveLength(0);
  });

  it("rejects a malformed remote event without applying any of the batch", () => {
    const a = openReplica();
    const b = openReplica({ joinWorkspaceId: a.core.workspaceId });
    a.core.capture.createNote({ title: "x", doc: doc("x") });
    const batch = a.core.replication.exportEvents(0) as unknown as RawEvent[];
    const bad = { ...batch[0]!, hlc: "garbage" };
    expect(() => b.core.replication.applyRemote([batch[0]!, bad])).toThrow();
    expect(b.storage.listItems()).toHaveLength(0);
  });
});

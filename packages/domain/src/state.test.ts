import { describe, expect, it } from "vitest";
import { fold } from "./state.js";
import { formatHlc } from "./hlc.js";
import type { DomainEvent } from "./events.js";

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const h = (wall: number, dev = 3) => formatHlc({ wallMs: wall, counter: 0, deviceId: id(dev) });
const v = (n: number, parent: number | null) => ({
  versionId: id(n), contentHash: `h${n}`, bodyRef: "{}", parentVersionId: parent === null ? null : id(parent),
});

const created: DomainEvent = {
  eventId: id(100), workspaceId: id(2), deviceId: id(3), hlc: h(1000), actor: "user",
  type: "item.created", schemaVersion: 1, payload: { itemId: id(10), kind: "note", version: v(11, null) },
};
const editA: DomainEvent = {
  eventId: id(101), workspaceId: id(2), deviceId: id(3), hlc: h(2000, 3), actor: "user",
  type: "item.version_added", schemaVersion: 1, payload: { itemId: id(10), version: v(12, 11) },
};
const editB: DomainEvent = {
  eventId: id(102), workspaceId: id(2), deviceId: id(4), hlc: h(3000, 4), actor: "user",
  type: "item.version_added", schemaVersion: 1, payload: { itemId: id(10), version: v(13, 11) },
};
const deletion: DomainEvent = {
  eventId: id(103), workspaceId: id(2), deviceId: id(3), hlc: h(4000, 3), actor: "user",
  type: "item.deleted", schemaVersion: 1, payload: { itemId: id(10) },
};
const restoration: DomainEvent = {
  eventId: id(104), workspaceId: id(2), deviceId: id(3), hlc: h(5000, 3), actor: "user",
  type: "item.restored", schemaVersion: 1, payload: { itemId: id(10) },
};
const recovered: DomainEvent = {
  eventId: id(109), workspaceId: id(2), deviceId: id(5), hlc: h(6000, 5), actor: "user",
  type: "item.version_recovered", schemaVersion: 1,
  payload: {
    itemId: id(10),
    sourceRejectedEventId: id(110),
    sourceVersionId: id(111),
    version: v(14, 12),
  },
};

describe("fold", () => {
  it("picks the version with the greatest HLC as head", () => {
    expect(fold([created, editA, editB]).items[id(10)]!.headVersionId).toBe(id(13));
  });

  it("is independent of delivery order and ignores duplicates", () => {
    const x = fold([created, editA, editB]);
    const y = fold([editB, created, editA, editA, created]);
    expect(y).toEqual(x);
  });

  it("ignores adapter-local sequence metadata when identifying duplicate events", () => {
    const first = { ...created, seq: 12 } as DomainEvent;
    const replay = { ...created, seq: 81 } as DomainEvent;
    expect(fold([first, replay])).toEqual(fold([created]));
  });

  it("rejects conflicting content that reuses an event identity", () => {
    const collision: DomainEvent = { ...created, actor: "different-actor" };
    expect(() => fold([created, collision])).toThrow(/Conflicting eventId/);
  });

  it("keeps every version in history (concurrent edits are not lost)", () => {
    expect(Object.keys(fold([created, editA, editB]).items[id(10)]!.versions)).toHaveLength(3);
  });

  it("applies a recovered version as a new child without mutating rejected source history", () => {
    const state = fold([created, editA, recovered]);
    const item = state.items[id(10)]!;
    expect(item.versions[id(14)]).toMatchObject({
      id: id(14),
      parentVersionId: id(12),
      contentHash: "h14",
      authorDeviceId: id(5),
    });
    expect(item.headVersionId).toBe(id(14));
    expect(item.versions[id(12)]).toBeDefined();
  });

  it("replays tombstones deterministically and preserves the deletion HLC", () => {
    const x = fold([created, editA, editB, deletion]);
    const y = fold([deletion, editB, created, editA, deletion]);
    expect(y).toEqual(x);
    expect(x.items[id(10)]!.deletedHlc).toBe(deletion.hlc);
    expect(Object.keys(x.items[id(10)]!.versions)).toHaveLength(3);
  });

  it("applies restore as a lifecycle decision and retains its HLC watermark", () => {
    const restored = fold([created, deletion, restoration]).items[id(10)]!;
    expect(restored.deletedHlc).toBeNull();
    expect(restored.lifecycleHlc).toBe(restoration.hlc);
    // An older delete arriving after the restore cannot re-tombstone the item.
    const olderDelete = { ...deletion, hlc: h(4500, 4) };
    const replica = fold([created, restoration, olderDelete]).items[id(10)]!;
    expect(replica.deletedHlc).toBeNull();
    expect(replica.lifecycleHlc).toBe(restoration.hlc);
  });

  it("rejects version ancestry that points into another item", () => {
    const foreignCreated: DomainEvent = {
      eventId: id(105), workspaceId: id(2), deviceId: id(3), hlc: h(1500), actor: "user",
      type: "item.created", schemaVersion: 1,
      payload: { itemId: id(20), kind: "note", version: v(21, null) },
    };
    const crossItemEdit: DomainEvent = {
      ...editA,
      eventId: id(106),
      hlc: h(2500),
      payload: { itemId: id(10), version: v(22, 21) },
    };
    expect(() => fold([created, foreignCreated, crossItemEdit])).toThrow(/cross-item parent/);
  });

  it("requires item.created to establish a root version", () => {
    const invalidRoot: DomainEvent = {
      ...created,
      payload: { ...created.payload, version: v(11, 12) },
    };
    expect(() => fold([invalidRoot])).toThrow(/root version/);
  });

  it("rejects a non-root version without a parent", () => {
    const invalid: DomainEvent = {
      ...editA,
      eventId: id(108),
      payload: { ...editA.payload, version: { ...editA.payload.version, parentVersionId: null } },
    };
    expect(() => fold([created, invalid])).toThrow(/must reference a parent version/);
  });

  it("rejects a version ID reused by a different event", () => {
    const collision: DomainEvent = {
      ...editB,
      eventId: id(107),
      hlc: h(3001, 4),
      payload: { itemId: id(10), version: v(12, 11) },
    };
    expect(() => fold([created, editA, collision])).toThrow(/Conflicting versionId/);
  });

  it("rejects a version, deletion or restore for an item that was never created", () => {
    expect(() => fold([editA])).toThrow(/before item.created/);
    expect(() => fold([deletion])).toThrow(/before item.created/);
    expect(() => fold([restoration])).toThrow(/before item.created/);
  });
});

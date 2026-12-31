import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fold, isUuidV7, type NoteBanner, type NotePageImage, type PMNode } from "@kos/domain";
import { fakeClock, openReplica } from "./test-helpers.js";

const doc = (text: string): PMNode => ({
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text, marks: [{ type: "bold" }] }] },
    { type: "horizontalRule" },
  ],
});

const banner: NoteBanner = {
  layout: "horizontal",
  src: "data:image/webp;base64,AA==",
  alt: "test-banner.webp",
};

describe("CaptureService", () => {
  it("mints a workspace id and device id on first run and keeps them", () => {
    const { core, storage } = openReplica();
    expect(isUuidV7(core.workspaceId)).toBe(true);
    expect(isUuidV7(core.deviceId)).toBe(true);
    expect(storage.readMeta("workspace_id")).toBe(core.workspaceId);
  });

  it("creates a note whose items, versions and events carry workspace_id and UUIDv7 ids", () => {
    const { core, storage } = openReplica();
    const n = core.capture.createNote({ title: "Untitled", doc: doc("Lorem Ipsum") });
    expect(isUuidV7(n.id)).toBe(true);
    expect(n.workspaceId).toBe(core.workspaceId);
    const item = storage.getItem(n.id)!;
    expect(item.workspaceId).toBe(core.workspaceId);
    const events = storage.readEvents(0);
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe("item.created");
    expect(events[0]!.workspaceId).toBe(core.workspaceId);
  });

  it("lists live note summaries without resolving image blobs", () => {
    const { core, storage } = openReplica();
    const image: NotePageImage = {
      id: "summary-image",
      src: "data:image/webp;base64,AA==",
      alt: "summary.webp",
      x: 0,
      y: 0,
      width: 160,
      height: 90,
    };
    const first = core.capture.createNote({ title: "First note", doc: doc("first"), images: [image] });
    const second = core.capture.createNote({ title: "Second note", doc: doc("second") });
    const getBlob = vi.spyOn(storage, "getBlob");

    expect(core.capture.listNoteSummaries()).toEqual([
      { id: first.id, title: "First note", updatedHlc: first.updatedHlc },
      { id: second.id, title: "Second note", updatedHlc: second.updatedHlc },
    ]);
    expect(getBlob).not.toHaveBeenCalled();

    core.capture.deleteNote(first.id);
    expect(core.capture.listNoteSummaries()).toEqual([
      { id: second.id, title: "Second note", updatedHlc: second.updatedHlc },
    ]);
  });

  it("assigns stable block ids and keeps them across saves", () => {
    const { core } = openReplica();
    const n = core.capture.createNote({ title: "T", doc: doc("a") });
    const ids = n.doc.content!.map((b) => b.attrs!["id"]);
    expect(ids.every((i) => isUuidV7(i))).toBe(true);
    const saved = core.capture.saveNote(n.id, { title: "T", doc: { ...n.doc, content: [{ ...n.doc.content![0]!, content: [{ type: "text", text: "ab" }] }, n.doc.content![1]!] } });
    expect(saved.changed).toBe(true);
    expect(saved.note.doc.content!.map((b) => b.attrs!["id"])).toEqual(ids);
  });

  it("does not create a version when the content is unchanged (autosave is idempotent)", () => {
    const { core, storage } = openReplica();
    const n = core.capture.createNote({ title: "T", doc: doc("a") });
    const again = core.capture.saveNote(n.id, { title: "T", doc: n.doc });
    expect(again.changed).toBe(false);
    expect(storage.listVersions(n.id)).toHaveLength(1);
    expect(storage.readEvents(0)).toHaveLength(1);
  });

  it("persists one optional banner per note and allows replacing or removing it", () => {
    const { core, storage } = openReplica();
    const n = core.capture.createNote({ title: "T", doc: doc("a"), banner });
    expect(n.banner).toEqual(banner);

    const vertical = { ...banner, layout: "vertical" as const, side: "right" as const };
    const replaced = core.capture.saveNote(n.id, { title: "T", doc: n.doc, banner: vertical });
    expect(replaced.changed).toBe(true);
    expect(replaced.note.banner).toEqual(vertical);

    const removed = core.capture.saveNote(n.id, { title: "T", doc: n.doc });
    expect(removed.changed).toBe(true);
    expect(removed.note.banner).toBeUndefined();
    expect(storage.listVersions(n.id)).toHaveLength(3);
  });


  it("persists independent page images and updates their position, size and crop", () => {
    const { core, storage } = openReplica();
    const image: NotePageImage = {
      id: "page-image-1",
      src: "data:image/webp;base64,AA==",
      alt: "portrait.webp",
      x: 40,
      y: 72,
      width: 480,
      height: 720,
      crop: { x: 50, y: 50, zoom: 1 },
    };
    const note = core.capture.createNote({ title: "T", doc: doc("a"), images: [image] });
    expect(note.images).toEqual([image]);

    const moved = { ...image, x: 128, y: 96, width: 520, height: 780, crop: { x: 36, y: 64, zoom: 1.4 } };
    const saved = core.capture.saveNote(note.id, { title: "T", doc: note.doc, images: [moved] });
    expect(saved.changed).toBe(true);
    expect(core.capture.getNote(note.id)?.images).toEqual([moved]);

    const removed = core.capture.saveNote(note.id, { title: "T", doc: note.doc, images: [] });
    expect(removed.changed).toBe(true);
    expect(core.capture.getNote(note.id)?.images).toEqual([]);
    expect(storage.listVersions(note.id)).toHaveLength(3);
  });

  it("decodes and hashes each unchanged image source only once across autosaves", () => {
    const { core, storage } = openReplica();
    const image: NotePageImage = {
      id: "cached-image",
      src: "data:image/webp;base64,AAECAwQFBgcICQ==",
      alt: "cached.webp",
      x: 0,
      y: 0,
      width: 320,
      height: 240,
    };
    const putBlob = vi.spyOn(storage, "putBlob");
    const note = core.capture.createNote({
      title: "Cached image",
      doc: doc("start"),
      images: [image],
    });
    expect(putBlob).toHaveBeenCalledTimes(1);

    for (let index = 0; index < 25; index += 1) {
      core.capture.saveNote(note.id, {
        title: "Cached image",
        doc: doc("autosave " + index),
        images: [{ ...image, x: index }],
      });
    }

    expect(putBlob).toHaveBeenCalledTimes(1);
    expect(core.capture.getNote(note.id)?.images[0]?.src).toBe(image.src);
    putBlob.mockRestore();
  });

  it("keeps notes readable and editable when one image blob is missing", () => {
    const { core, storage } = openReplica();
    const firstImage: NotePageImage = {
      id: "missing-image",
      src: "data:image/webp;base64,AA==",
      alt: "missing.webp",
      x: 0,
      y: 0,
      width: 320,
      height: 240,
    };
    const secondImage: NotePageImage = {
      id: "healthy-image",
      src: "data:image/webp;base64,AQ==",
      alt: "healthy.webp",
      x: 340,
      y: 0,
      width: 320,
      height: 240,
    };
    const created = core.capture.createNote({
      title: "Missing blob",
      doc: doc("before"),
      images: [firstImage, secondImage],
    });
    const body = JSON.parse(storage.getVersion(created.versionId)!.bodyRef) as {
      images: Array<{ id: string; src: string }>;
    };
    const missingHash = body.images.find((image) => image.id === firstImage.id)!.src.slice("blob:".length);
    const originalGetBlob = storage.getBlob.bind(storage);

    // Simulate a missing file without changing the note's immutable version.
    Object.defineProperty(storage, "getBlob", {
      configurable: true,
      value: (hash: string) => hash === missingHash ? undefined : originalGetBlob(hash),
    });

    const opened = core.capture.getNote(created.id);
    expect(opened).toBeDefined();
    expect(opened!.title).toBe("Missing blob");
    expect(opened!.images[0]!.src).toBe("blob:" + missingHash);
    expect(opened!.images[1]!.src).toBe(secondImage.src);

    // A normal autosave must keep the missing reference and persist unrelated edits.
    const saved = core.capture.saveNote(created.id, {
      title: "Edited while image is missing",
      doc: doc("after"),
      images: opened!.images,
    });
    expect(saved.changed).toBe(true);
    expect(saved.note.title).toBe("Edited while image is missing");
    expect(saved.note.images[0]!.src).toBe("blob:" + missingHash);
    expect(saved.note.images[1]!.src).toBe(secondImage.src);

    const latestBody = JSON.parse(storage.getVersion(saved.note.versionId)!.bodyRef) as {
      images: Array<{ id: string; src: string }>;
    };
    expect(latestBody.images.find((image) => image.id === firstImage.id)!.src)
      .toBe("blob:" + missingHash);
    expect(storage.listVersions(created.id)).toHaveLength(2);
  });

  it("stores a 1 MiB page image once and keeps only blob references in autosave history", () => {
    const { core, storage } = openReplica();
    const bytes = Buffer.alloc(1024 * 1024, 0x5a);
    const src = "data:image/webp;base64," + bytes.toString("base64");
    const image: NotePageImage = {
      id: "large-image",
      src,
      alt: "large.webp",
      x: 0,
      y: 0,
      width: 480,
      height: 320,
    };

    const note = core.capture.createNote({ title: "Blob test", doc: doc("start"), images: [image] });
    const firstVersion = storage.listVersions(note.id)[0]!;
    const firstBody = JSON.parse(firstVersion.bodyRef) as { images: Array<{ src: string }> };
    expect(firstBody.images[0]!.src).toMatch(/^blob:[0-9a-f]{64}$/);
    const blobHash = firstBody.images[0]!.src.slice("blob:".length);
    expect(storage.getBlob(blobHash)?.bytes.byteLength).toBe(bytes.byteLength);
    expect(note.images[0]!.src).toBe(src);

    for (let index = 1; index <= 100; index += 1) {
      core.capture.saveNote(note.id, {
        title: "Blob test",
        doc: doc("edit " + index),
        images: [{ ...image, x: index }],
      });
    }

    const versions = storage.listVersions(note.id);
    expect(versions).toHaveLength(101);
    expect(versions.every((version) => version.bodyRef.length < 2_000)).toBe(true);
    const eventsJson = JSON.stringify(storage.readEvents(0));
    expect(eventsJson.includes(src)).toBe(false);
    expect(eventsJson.length).toBeLessThan(src.length / 2);
    expect(storage.getBlob(blobHash)?.bytes.byteLength).toBe(bytes.byteLength);
    expect(core.capture.getNote(note.id)?.images[0]?.src).toBe(src);
  }, 20_000);

  it("appends an immutable version, linked to its parent, when the title or body changes", () => {
    const { core, storage } = openReplica();
    const n = core.capture.createNote({ title: "T", doc: doc("a") });
    const r1 = core.capture.saveNote(n.id, { title: "New title", doc: n.doc });
    expect(r1.changed).toBe(true);
    expect(r1.note.title).toBe("New title");
    const versions = storage.listVersions(n.id);
    expect(versions).toHaveLength(2);
    expect(versions[1]!.parentVersionId).toBe(versions[0]!.id);
    expect(core.capture.getNote(n.id)!.versionId).toBe(versions[1]!.id);
    // the first version is still readable and unchanged
    expect(JSON.parse(versions[0]!.bodyRef).title).toBe("T");
  });

  it("rejects invalid input and unknown notes", () => {
    const { core } = openReplica();
    expect(() => core.capture.createNote({ title: 5 as unknown as string, doc: doc("a") })).toThrow(/title/);
    expect(() => core.capture.createNote({ title: "x".repeat(1001), doc: doc("a") })).toThrow(/title/);
    expect(() => core.capture.createNote({ title: "T", doc: { type: "paragraph" } })).toThrow(/document/);
    expect(() => core.capture.createNote({ title: "T", doc: doc("a"), banner: { layout: "invalid" } as unknown as NoteBanner })).toThrow(/banner/);
    expect(() => core.capture.saveNote("01900000-0000-7000-8000-000000000001", { title: "T", doc: doc("a") })).toThrow(/not found/);
    expect(core.capture.getNote("nope")).toBeUndefined();
  });

  it("records soft deletion as a replayable tombstone and makes repeated deletes idempotent", () => {
    const { core, storage } = openReplica();
    const note = core.capture.createNote({ title: "To delete", doc: doc("keep history") });

    expect(core.capture.deleteNote(note.id)).toBe(true);
    const deleted = storage.getItem(note.id)!;
    expect(deleted.deletedHlc).toBe(storage.maxHlc());
    expect(core.capture.getNote(note.id)).toBeUndefined();
    expect(core.capture.listNoteIds()).toEqual([]);
    expect(core.capture.deleteNote(note.id)).toBe(false);
    expect(storage.readEvents(0).map((event) => event.type)).toEqual(["item.created", "item.deleted"]);
    expect(storage.listVersions(note.id)).toHaveLength(1);
    expect(fold(storage.readEvents(0)).items[note.id]!.deletedHlc).toBe(deleted.deletedHlc);
    expect(() => core.capture.saveNote(note.id, { title: "resurrect", doc: doc("no") })).toThrow(/deleted/);
    expect(core.capture.listTrashNotes()).toEqual([{ id: note.id, title: "To delete", deletedHlc: deleted.deletedHlc! }]);

    expect(core.capture.restoreNote(note.id)).toBe(true);
    const restored = storage.getItem(note.id)!;
    expect(restored.deletedHlc).toBeNull();
    expect(restored.lifecycleHlc).toBe(storage.maxHlc());
    expect(core.capture.getNote(note.id)?.title).toBe("To delete");
    expect(core.capture.listTrashNotes()).toEqual([]);
    expect(core.capture.restoreNote(note.id)).toBe(false);
    expect(storage.readEvents(0).map((event) => event.type)).toEqual([
      "item.created", "item.deleted", "item.restored",
    ]);
    expect(fold(storage.readEvents(0)).items[note.id]!.deletedHlc).toBeNull();
  });

  it("lists live notes oldest first", () => {
    const clock = fakeClock();
    const { core } = openReplica({ clock });
    const a = core.capture.createNote({ title: "A", doc: doc("a") });
    clock.advance(10);
    const b = core.capture.createNote({ title: "B", doc: doc("b") });
    expect(core.capture.listNoteIds()).toEqual([a.id, b.id]);
  });

  it("keeps live state equal to fold(events) after a series of edits (replay test)", () => {
    const { core, storage } = openReplica();
    const n = core.capture.createNote({ title: "T", doc: doc("a") });
    for (let i = 0; i < 5; i++) core.capture.saveNote(n.id, { title: "T" + i, doc: doc("x" + i) });
    const folded = fold(storage.readEvents(0)).items[n.id]!;
    expect(folded.headVersionId).toBe(storage.getItem(n.id)!.headVersionId);
    expect(Object.keys(folded.versions).sort()).toEqual(storage.listVersions(n.id).map((v) => v.id).sort());
  });

  it("survives a restart: same ids, same note, and the clock never goes backwards", () => {
    const dir = mkdtempSync(join(tmpdir(), "kos-restart-"));
    try {
      const path = join(dir, "core.db");
      const clock1 = fakeClock(1_800_000_050_000);
      const first = openReplica({ path, snapshotDir: dir, clock: clock1 });
      const n = first.core.capture.createNote({ title: "T", doc: doc("a") });
      const lastHlc = first.storage.maxHlc()!;
      first.storage.close();

      // restart with a wall clock that is *behind* what was persisted
      const second = openReplica({ path, snapshotDir: dir, clock: fakeClock(1_800_000_000_000) });
      expect(second.core.workspaceId).toBe(first.core.workspaceId);
      expect(second.core.deviceId).toBe(first.core.deviceId);
      expect(second.core.capture.getNote(n.id)!.title).toBe("T");
      second.core.capture.saveNote(n.id, { title: "after restart", doc: doc("a") });
      expect(second.storage.maxHlc()! > lastHlc).toBe(true);
      second.storage.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

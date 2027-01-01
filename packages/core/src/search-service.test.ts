import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openReplica } from "./test-helpers.js";

describe("SearchService", () => {
  let active: ReturnType<typeof openReplica> | undefined;
  afterEach(() => { active?.storage.close(); active = undefined; });

  it("indexes note titles and body text, refreshes edited heads, and follows trash restore", () => {
    active = openReplica();
    const { core } = active;
    const note = core.capture.createNote({
      title: "برنامه‌ریزی کانبان",
      doc: {
        type: "doc",
        content: [{
          type: "paragraph",
          content: [{ type: "text", text: "مديريت پروژه و زمان‌بندی هفتگی تیم" }],
        }],
      },
    });

    expect(core.search.searchNotes("مدیریت")).toMatchObject([
      { itemId: note.id, title: "برنامه‌ریزی کانبان", matchCount: 1 },
    ]);
    expect(core.search.searchNotes("زمانبندی")).toHaveLength(1);

    core.capture.saveNote(note.id, {
      title: "بودجهٔ عملیاتی",
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "هزینه‌های جاری" }] }] },
    });
    expect(core.search.searchNotes("مدیریت")).toHaveLength(0);
    expect(core.search.searchNotes("بودجه")).toHaveLength(1);

    expect(core.capture.deleteNote(note.id)).toBe(true);
    expect(core.search.searchNotes("بودجه")).toHaveLength(0);
    expect(core.capture.restoreNote(note.id)).toBe(true);
    expect(core.search.searchNotes("بودجه")).toHaveLength(1);
  });


  it("rebuilds an empty or lost derived index from persisted current note heads on startup", () => {
    const dir = mkdtempSync(join(tmpdir(), "kos-search-rebuild-"));
    const path = join(dir, "core.db");
    let first: ReturnType<typeof openReplica> | undefined;
    let second: ReturnType<typeof openReplica> | undefined;
    try {
      first = openReplica({ path, snapshotDir: dir });
      const note = first.core.capture.createNote({
        title: "دانش معماری",
        doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "طراحی سیستم محلی" }] }] },
      });
      first.storage.unsafeRawHandle().prepare("DELETE FROM note_search").run();
      first.storage.close();
      first = undefined;

      second = openReplica({ path, snapshotDir: dir });
      expect(second.core.search.searchNotes("معماری")).toMatchObject([{ itemId: note.id, versionId: expect.any(String) }]);
    } finally {
      first?.storage.close();
      second?.storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rebuilds search results after receiving note events from another replica", () => {
    const source = openReplica();
    const receiver = openReplica({ joinWorkspaceId: source.core.workspaceId });
    try {
      const note = source.core.capture.createNote({
        title: "امنیت اطلاعات",
        doc: {
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: "رمزگذاری محلی و حریم خصوصی" }] }],
        },
      });

      const applied = receiver.core.replication.applyRemote(source.core.replication.exportEvents());
      expect(applied.appended).toBe(1);
      expect(receiver.core.search.searchNotes("رمزگذاری")).toMatchObject([{ itemId: note.id, title: "امنیت اطلاعات" }]);
    } finally {
      source.storage.close();
      receiver.storage.close();
    }
  });


  it("counts matching occurrences across the current title and body", () => {
    active = openReplica();
    const note = active.core.capture.createNote({
      title: "مدیریت دانش",
      doc: {
        type: "doc",
        content: [{
          type: "paragraph",
          content: [{
            type: "text",
            text: "مديريت پروژه و مدیریت منابع؛ مدیریت دانش تیم",
          }],
        }],
      },
    });

    expect(active.core.search.searchNotes("مدیریت")).toMatchObject([
      { itemId: note.id, matchCount: 4 },
    ]);
  });

  it("keeps recent search history bounded, normalized and local to the workspace database", () => {
    active = openReplica();
    const { search } = active.core;
    search.replaceRecentSearches([
      "  برنامه   روزانه ",
      "مديريت",
      "مدیریت",
      ...Array.from({ length: 12 }, (_, index) => "query " + index),
    ]);
    expect(search.getRecentSearches()).toEqual([
      "برنامه روزانه",
      "مديريت",
      ...Array.from({ length: 8 }, (_, index) => "query " + index),
    ]);

    search.recordRecentSearch("مدیریت");
    expect(search.getRecentSearches().slice(0, 3)).toEqual([
      "مدیریت",
      "برنامه روزانه",
      "query 0",
    ]);
    search.recordRecentSearch("!!!");
    search.recordRecentSearch("x".repeat(201));
    expect(search.getRecentSearches().slice(0, 3)).toEqual([
      "مدیریت",
      "برنامه روزانه",
      "query 0",
    ]);
    expect(search.searchNotes("x".repeat(201))).toEqual([]);
  });

  it("persists recent searches across a workspace restart without adding them to the event log", () => {
    const dir = mkdtempSync(join(tmpdir(), "kos-search-history-"));
    const path = join(dir, "core.db");
    let first: ReturnType<typeof openReplica> | undefined;
    let second: ReturnType<typeof openReplica> | undefined;
    try {
      first = openReplica({ path, snapshotDir: dir });
      first.core.search.replaceRecentSearches(["مدیریت دانش", "project roadmap"]);
      const eventCount = first.core.replication.exportEvents().length;
      first.storage.close();
      first = undefined;

      second = openReplica({ path, snapshotDir: dir });
      expect(second.core.search.getRecentSearches()).toEqual(["مدیریت دانش", "project roadmap"]);
      expect(second.core.replication.exportEvents()).toHaveLength(eventCount);
    } finally {
      first?.storage.close();
      second?.storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("does not add an index entry for deleted notes during a rebuild", () => {
    active = openReplica();
    const { core } = active;
    const note = core.capture.createNote({
      title: "جلسهٔ محرمانه",
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "موضوع خصوصی" }] }] },
    });
    core.capture.deleteNote(note.id);
    expect(core.search.rebuild()).toBe(0);
    expect(core.search.searchNotes("محرمانه")).toHaveLength(0);
  });
});

import { afterEach, describe, expect, it } from "vitest";
import { SqliteStorage } from "./sqlite-storage.js";

describe("SqliteStorage: rebuildable FTS5 note index", () => {
  let storage: SqliteStorage | undefined;
  afterEach(() => { storage?.close(); storage = undefined; });

  it("matches Persian-normalized title and body prefixes and replaces stale versions", () => {
    storage = SqliteStorage.open({ path: ":memory:" });
    storage.replaceSearchDocument({
      itemId: "note-1", versionId: "version-1",
      updatedHlc: "00000000000000000001:000000:test",
      displayTitle: "مديريت پروژه", title: "مدیریت پروژه", keywords: "مدیریت پروژه برنامهریزی",
      body: "برنامهریزی هفتگی و زمانبندی کارها",
    });
    expect(storage.searchNotes("مديريت")).toHaveLength(1);
    expect(storage.searchNotes("زمانبندی")).toHaveLength(1);
    expect(storage.searchNotes("برنامه‌ری")).toHaveLength(1);
    expect(storage.searchNotes("مديريت")[0]?.title).toBe("مديريت پروژه");

    storage.replaceSearchDocument({
      itemId: "note-1", versionId: "version-2",
      updatedHlc: "00000000000000000002:000000:test",
      displayTitle: "بودجه", title: "بودجه", keywords: "بودجه مالی", body: "هزینه‌های عملیاتی",
    });
    expect(storage.searchNotes("مديريت")).toHaveLength(0);
    expect(storage.searchNotes("بودجه")).toMatchObject([{ itemId: "note-1", versionId: "version-2" }]);
    storage.removeSearchDocument("note-1");
    expect(storage.searchNotes("بودجه")).toHaveLength(0);
  });

  it("atomically rebuilds the derived index from the supplied live-note snapshot", () => {
    storage = SqliteStorage.open({ path: ":memory:" });
    storage.replaceSearchDocument({
      itemId: "old", versionId: "old-v1", updatedHlc: "1",
      displayTitle: "قدیمی", title: "قدیمی", keywords: "قدیمی", body: "یادداشت قبلی",
    });
    storage.rebuildSearchIndex([{
      itemId: "new", versionId: "new-v1", updatedHlc: "2",
      displayTitle: "جدید", title: "جدید", keywords: "جدید", body: "یادداشت تازه",
    }]);
    expect(storage.searchNotes("قبلی")).toHaveLength(0);
    expect(storage.searchNotes("تازه")).toMatchObject([{ itemId: "new" }]);
  });
});

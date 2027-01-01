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

  it("requires all query terms and ranks title matches above body-only matches", () => {
    storage = SqliteStorage.open({ path: ":memory:" });
    storage.replaceSearchDocument({
      itemId: "title-match", versionId: "title-v1",
      updatedHlc: "00000000000000000001:000000:test",
      displayTitle: "Secure architecture", title: "secure architecture",
      keywords: "secure architecture", body: "A reference note.",
    });
    storage.replaceSearchDocument({
      itemId: "body-match", versionId: "body-v1",
      updatedHlc: "00000000000000000002:000000:test",
      displayTitle: "Reference", title: "reference",
      keywords: "reference", body: "Secure architecture.",
    });

    const matches = storage.searchNotes("secure architect");
    expect(matches.map((match) => match.itemId)).toEqual(["title-match", "body-match"]);
    expect(matches[0]?.matchCount).toBe(2);
    expect(matches[0]?.snippet).toContain("\\uE000");
    expect(storage.searchNotes("secure missing")).toHaveLength(0);
  });

  it("stores bounded local search history in insertion order", () => {
    storage = SqliteStorage.open({ path: ":memory:" });
    storage.replaceRecentSearches(["first query", "second query", "first query", ""]);
    expect(storage.getRecentSearches()).toEqual(["first query", "second query"]);
    storage.replaceRecentSearches(["newest query"]);
    expect(storage.getRecentSearches()).toEqual(["newest query"]);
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

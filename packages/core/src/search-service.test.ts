import { describe, expect, it } from "vitest";
import type { PMNode } from "@kos/domain";
import { fakeClock, openReplica } from "./test-helpers.js";

const document = (paragraphs: string[]): PMNode => ({
  type: "doc",
  content: paragraphs.map((text) => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  })),
});

describe("SearchService", () => {
  it("searches note titles and rich-text bodies and ranks title matches first", () => {
    const { core } = openReplica();
    const titleMatch = core.capture.createNote({
      title: "Roadmap options",
      doc: document(["Notes from the planning session"]),
    });
    const bodyMatch = core.capture.createNote({
      title: "Project plan",
      doc: document(["The roadmap includes a local-first milestone"]),
    });

    const results = core.search.searchNotes("roadmap");
    expect(results.map((result) => result.id)).toEqual([titleMatch.id, bodyMatch.id]);
    expect(results[1]!.excerpt).toContain("roadmap");
  });

  it("requires every query term and matches normalized text", () => {
    const { core } = openReplica();
    const match = core.capture.createNote({
      title: "Cafe\u0301 migration",
      doc: document(["Release notes for the next milestone"]),
    });
    core.capture.createNote({
      title: "Cafe\u0301 menu",
      doc: document(["A menu and opening hours"]),
    });

    expect(core.search.searchNotes("café release").map((result) => result.id)).toEqual([match.id]);
  });

  it("returns recent notes for an empty query", () => {
    const clock = fakeClock();
    const { core } = openReplica({ clock });
    const older = core.capture.createNote({ title: "Older note", doc: document(["First"]) });
    clock.advance(10);
    const newer = core.capture.createNote({ title: "Newer note", doc: document(["Second"]) });

    expect(core.search.searchNotes("").map((result) => result.id)).toEqual([newer.id, older.id]);
  });

  it("returns no result for an unmatched term and respects the result limit", () => {
    const { core } = openReplica();
    const first = core.capture.createNote({ title: "Alpha", doc: document(["common word"]) });
    const second = core.capture.createNote({ title: "Beta", doc: document(["common word"]) });

    expect(core.search.searchNotes("not-present")).toEqual([]);
    expect(core.search.searchNotes("common", 1)).toHaveLength(1);
    expect(core.search.searchNotes("common", 1)[0]!.id).toBe(second.id);
    expect(core.search.searchNotes("common", 20).map((result) => result.id)).toContain(first.id);
  });

  it("normalizes Arabic and Persian letter variants", () => {
    const { core } = openReplica();
    const note = core.capture.createNote({
      title: "کِتابخانه محلی",
      doc: document(["یادداشت فارسی"]),
    });

    expect(core.search.searchNotes("كِتابخانه محلی").map((result) => result.id)).toEqual([note.id]);
  });

  it("keeps excerpts aligned when Persian diacritics are removed", () => {
    const { core } = openReplica();
    const prefix = "مقدمه ".repeat(35);
    const target = "کِتابخانه";
    const note = core.capture.createNote({
      title: "یادداشت",
      doc: document([prefix + target + " و ادامهٔ متن برای جستجو"]),
    });

    const result = core.search.searchNotes("کتابخانه").find((item) => item.id === note.id);
    expect(result?.excerpt).toContain(target);
  });

  it("rejects queries with more than twelve unique terms instead of silently ignoring terms", () => {
    const { core } = openReplica();
    const query = Array.from({ length: 13 }, (_, index) => "term" + index).join(" ");
    expect(() => core.search.searchNotes(query)).toThrow(/Too many search terms/);
  });

  it("rejects oversized queries", () => {
    const { core } = openReplica();
    expect(() => core.search.searchNotes("x".repeat(201))).toThrow(/query/);
  });
});

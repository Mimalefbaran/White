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

  it("does not show recent notes before the user enters a search term", () => {
    const { core } = openReplica();
    core.capture.createNote({ title: "Current note", doc: document(["Some content"]) });

    expect(core.search.searchNotes("")).toEqual([]);
    expect(core.search.searchNotes("   ")).toEqual([]);
    expect(core.search.searchNotes("، ـ")).toEqual([]);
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

  it("matches Persian text across Arabic letter variants, diacritics and half-spaces", () => {
    const { core } = openReplica();
    const note = core.capture.createNote({
      title: "آیین‌نامهٔ کتابخانه",
      doc: document(["این کتاب‌ها برای مراجعه‌کنندگان نگهداری می‌شوند"]),
    });

    expect(core.search.searchNotes("ايين نامهٔ كتابخانه").map((result) => result.id)).toEqual([note.id]);
    expect(core.search.searchNotes("کتاب ها").map((result) => result.id)).toEqual([note.id]);
  });

  it("matches Persian words with or without a zero-width non-joiner", () => {
    const { core } = openReplica();
    const note = core.capture.createNote({
      title: "یادداشت فارسی",
      doc: document(["متن دربارهٔ ياد‌گِيري و تمرین روزانه"]),
    });

    expect(core.search.searchNotes("یادگیری").map((result) => result.id)).toEqual([note.id]);
  });

  it("centres an excerpt on an exact multi-word phrase instead of an earlier isolated term", () => {
    const { core } = openReplica();
    const body = "tincidunt ".repeat(24) +
      "context words ".repeat(12) +
      "tincidunt consequat appears together here.";
    const note = core.capture.createNote({
      title: "Phrase search",
      doc: document([body]),
    });

    const result = core.search.searchNotes("tincidunt consequat")
      .find((item) => item.id === note.id);
    expect(result?.excerpt).toContain("tincidunt consequat");
  });

  it("reports all whole-word occurrences of a single query term", () => {
    const { core } = openReplica();
    const note = core.capture.createNote({
      title: "Occurrence count",
      doc: document(["tincidunt tincidunt tincidunt tincidunt tincidunt untincidunt tinciduntx"]),
    });

    const result = core.search.searchNotes("tincidunt").find((item) => item.id === note.id);
    expect(result?.matchCount).toBe(5);
  });

  it("counts exact phrase occurrences before considering separate query terms", () => {
    const { core } = openReplica();
    const note = core.capture.createNote({
      title: "Phrase count",
      doc: document(["tincidunt consequat; tincidunt; consequat; tincidunt consequat"]),
    });

    const result = core.search.searchNotes("tincidunt consequat").find((item) => item.id === note.id);
    expect(result?.matchCount).toBe(2);
  });

  it("counts separate whole-word terms when no contiguous phrase is present", () => {
    const { core } = openReplica();
    const note = core.capture.createNote({
      title: "Separate terms",
      doc: document(["tincidunt first, consequat second, tincidunt third, consequat fourth"]),
    });

    const result = core.search.searchNotes("tincidunt consequat").find((item) => item.id === note.id);
    expect(result?.matchCount).toBe(4);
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

import { describe, expect, it } from "vitest";
import {
  addRecentSearch,
  MAX_RECENT_SEARCHES,
  parseRecentSearches,
  removeRecentSearch,
} from "./search-history.js";

describe("recent search history", () => {
  it("adds the newest search first and removes case-insensitive duplicates", () => {
    expect(addRecentSearch(["notes", "project plan"], " Notes ")).toEqual(["Notes", "project plan"]);
  });

  it("keeps the history bounded to the ten most recent searches", () => {
    const existing = Array.from({ length: 12 }, (_, index) => `search ${index + 1}`);
    const updated = addRecentSearch(existing, "new search");
    expect(updated).toHaveLength(MAX_RECENT_SEARCHES);
    expect(updated[0]).toBe("new search");
    expect(updated.at(-1)).toBe("search 9");
  });

  it("normalizes whitespace and ignores empty queries", () => {
    expect(addRecentSearch(["existing"], "  multi   word   query  ")).toEqual(["multi word query", "existing"]);
    expect(addRecentSearch(["existing"], "   ")).toEqual(["existing"]);
  });

  it("deduplicates Persian Arabic-letter variants and joiner variants", () => {
    expect(addRecentSearch(["مديريت کسب‌وکار"], "مدیریت کسبوکار"))
      .toEqual(["مدیریت کسبوکار"]);
    expect(removeRecentSearch(["مديريت کسب‌وکار", "project plan"], "مدیریت کسبوکار"))
      .toEqual(["project plan"]);
  });

  it("loads valid history while dropping malformed entries and duplicates", () => {
    expect(parseRecentSearches(JSON.stringify(["  first   query ", 42, "FIRST QUERY", "", "second query"])))
      .toEqual(["first query", "second query"]);
  });

  it("removes one selected search and preserves the order of the rest", () => {
    expect(removeRecentSearch(["third", "second", "first"], " SECOND ")).toEqual(["third", "first"]);
  });

  it("returns a copy when the requested search is absent", () => {
    expect(removeRecentSearch(["first", "second"], "missing")).toEqual(["first", "second"]);
  });

  it("returns an empty history for invalid storage data", () => {
    expect(parseRecentSearches("{broken json")).toEqual([]);
    expect(parseRecentSearches(JSON.stringify({ query: "not a list" }))).toEqual([]);
    expect(parseRecentSearches(null)).toEqual([]);
  });
});

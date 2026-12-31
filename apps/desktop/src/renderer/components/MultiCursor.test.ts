import { describe, expect, it } from "vitest";
import { collectNonEmptySelectionRanges } from "./MultiCursor";

describe("multi-cursor selection ranges", () => {
  it("collects the primary and every independent secondary text selection", () => {
    expect(
      collectNonEmptySelectionRanges(
        { from: 5, to: 10 },
        [
          { anchor: 30, head: 27 },
          { anchor: 20, head: 24 },
        ],
      ),
    ).toEqual([
      { from: 27, to: 30 },
      { from: 20, to: 24 },
      { from: 5, to: 10 },
    ]);
  });

  it("ignores collapsed cursors and ranges overlapping an existing selection", () => {
    expect(
      collectNonEmptySelectionRanges(
        { from: 10, to: 20 },
        [
          { anchor: 15, head: 25 },
          { anchor: 30, head: 30 },
          { anchor: 2, head: 5 },
        ],
      ),
    ).toEqual([
      { from: 10, to: 20 },
      { from: 2, to: 5 },
    ]);
  });

  it("returns an empty list when there are only cursors", () => {
    expect(
      collectNonEmptySelectionRanges(
        null,
        [
          { anchor: 4, head: 4 },
          { anchor: 12, head: 12 },
        ],
      ),
    ).toEqual([]);
  });
});

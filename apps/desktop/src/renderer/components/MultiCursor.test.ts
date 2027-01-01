import { describe, expect, it } from "vitest";
import {
  collectNonEmptySelectionRanges,
  shouldPreventAltMenuShortcut,
  shouldStartMultiCursorGesture,
} from "./MultiCursor";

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
describe("Alt-first multi-cursor gesture", () => {
  it("starts a selection drag when Alt was pressed before pointerdown", () => {
    // Some Electron/platform pointer events do not reliably preserve altKey;
    // the plugin's keydown latch still records the modifier pressed first.
    expect(shouldStartMultiCursorGesture(0, false, true)).toBe(true);
  });

  it("also accepts the pointer event's Alt state", () => {
    expect(shouldStartMultiCursorGesture(0, true, false)).toBe(true);
  });

  it("does not start for an ordinary click or a non-primary mouse button", () => {
    expect(shouldStartMultiCursorGesture(0, false, false)).toBe(false);
    expect(shouldStartMultiCursorGesture(2, true, true)).toBe(false);
  });
});

describe("Alt menu suppression for the first editor drag", () => {
  it("suppresses the native menu when the editor is hovered but not yet focused", () => {
    expect(shouldPreventAltMenuShortcut(false, true)).toBe(true);
  });

  it("suppresses the native menu when the editor already has focus", () => {
    expect(shouldPreventAltMenuShortcut(true, false)).toBe(true);
  });

  it("does not suppress Alt outside the focused or hovered editor", () => {
    expect(shouldPreventAltMenuShortcut(false, false)).toBe(false);
  });
});

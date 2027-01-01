import { Extension } from "@tiptap/core";
import { type Node as ProseMirrorNode, type Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { canSplit } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

interface SecondarySelection {
  anchor: number;
  head: number;
}

type CursorMeta =
  | { type: "set"; selections: SecondarySelection[] }
  | { type: "clear" };

interface EditRange {
  from: number;
  to: number;
}

const multiCursorKey = new PluginKey<SecondarySelection[]>("noteMultiCursor");
const multiCursorActionMeta = "white:multi-cursor-action";

function clampPosition(doc: ProseMirrorNode, position: number) {
  return Math.max(0, Math.min(doc.content.size, position));
}

function textCursorPosition(
  doc: ProseMirrorNode,
  position: number,
  bias: -1 | 1 = 1,
): number | null {
  try {
    const resolved = doc.resolve(clampPosition(doc, position));
    if (!resolved.parent.inlineContent) return null;
    return TextSelection.near(resolved, bias).head;
  } catch {
    return null;
  }
}

function normalizeSelections(
  doc: ProseMirrorNode,
  selections: SecondarySelection[],
  primary: SecondarySelection,
) {
  const normalized = selections.flatMap((selection) => {
    const anchor = textCursorPosition(doc, selection.anchor, selection.anchor <= selection.head ? -1 : 1);
    const head = textCursorPosition(doc, selection.head, selection.anchor <= selection.head ? 1 : -1);
    if (anchor === null || head === null) return [];
    if (anchor === primary.anchor && head === primary.head) return [];
    if (anchor === head && anchor === primary.head) return [];
    const from = Math.min(anchor, head);
    const to = Math.max(anchor, head);
    const primaryFrom = Math.min(primary.anchor, primary.head);
    const primaryTo = Math.max(primary.anchor, primary.head);
    if (from < primaryTo && to > primaryFrom) return [];
    return [{ anchor, head }];
  });

  const unique = Array.from(
    new Map(normalized.map((selection) => [
      String(selection.anchor) + ":" + String(selection.head),
      selection,
    ])).values(),
  ).sort((left, right) =>
    Math.min(left.anchor, left.head) - Math.min(right.anchor, right.head),
  );

  const accepted: SecondarySelection[] = [];
  let previousTo = -1;
  for (const selection of unique) {
    const from = Math.min(selection.anchor, selection.head);
    const to = Math.max(selection.anchor, selection.head);
    if (from < previousTo) continue;
    accepted.push(selection);
    previousTo = Math.max(previousTo, to);
  }
  return accepted;
}

function selectionRange(selection: SecondarySelection): EditRange {
  return {
    from: Math.min(selection.anchor, selection.head),
    to: Math.max(selection.anchor, selection.head),
  };
}

function uniqueEditRanges(ranges: EditRange[]) {
  const ordered = [...ranges].sort(
    (left, right) => left.from - right.from || right.to - left.to,
  );
  const unique: EditRange[] = [];

  for (const range of ordered) {
    const previous = unique[unique.length - 1];
    if (
      previous &&
      (range.from < previous.to ||
        (range.from === previous.from && range.to === previous.to))
    ) continue;
    unique.push(range);
  }

  return unique.sort((left, right) => right.from - left.from);
}

/**
 * Returns every non-empty text range participating in a multi-cursor selection.
 * Ranges are ordered from right to left so callers can safely apply edits without
 * invalidating positions used by a later range.
 */
export function collectNonEmptySelectionRanges(
  primaryRange: EditRange | null,
  secondarySelections: readonly SecondarySelection[],
): EditRange[] {
  return uniqueEditRanges([
    ...(primaryRange && primaryRange.from < primaryRange.to ? [primaryRange] : []),
    ...secondarySelections
      .map(selectionRange)
      .filter((range) => range.from < range.to),
  ]);
}

/** Reads the primary text selection together with the plugin's secondary ranges. */
export function getMultiCursorSelectionRanges(state: EditorState): EditRange[] {
  const primaryRange = state.selection instanceof TextSelection
    ? { from: state.selection.from, to: state.selection.to }
    : null;
  return collectNonEmptySelectionRanges(
    primaryRange,
    multiCursorKey.getState(state) ?? [],
  );
}

/** True for transactions that update only the multi-cursor plugin state. */
export function isMultiCursorSelectionTransaction(transaction: Transaction): boolean {
  return transaction.getMeta(multiCursorKey) !== undefined;
}

/** Alt must already be held when the primary pointer press begins the gesture. */
export function shouldStartMultiCursorGesture(
  button: number,
  eventAltKey: boolean,
  altKeyHeld: boolean,
): boolean {
  return button === 0 && (eventAltKey || altKeyHeld);
}

/** Suppress the native app-menu Alt shortcut only while the editor is active or hovered. */
export function shouldPreventAltMenuShortcut(
  editorFocused: boolean,
  editorHovered: boolean,
): boolean {
  return editorFocused || editorHovered;
}

function adjacentTextRange(
  doc: ProseMirrorNode,
  position: number,
  direction: -1 | 1,
): EditRange | null {
  try {
    const resolved = doc.resolve(position);
    if (!resolved.parent.inlineContent) return null;

    if (direction < 0) {
      const node = resolved.nodeBefore;
      if (!node?.isText || !node.text) return null;
      const previousCharacter = Array.from(node.text).at(-1);
      return previousCharacter
        ? { from: position - previousCharacter.length, to: position }
        : null;
    }

    const node = resolved.nodeAfter;
    if (!node?.isText || !node.text) return null;
    const nextCharacter = Array.from(node.text)[0];
    return nextCharacter
      ? { from: position, to: position + nextCharacter.length }
      : null;
  } catch {
    return null;
  }
}

function moveTextPosition(
  doc: ProseMirrorNode,
  position: number,
  direction: -1 | 1,
) {
  try {
    const resolved = doc.resolve(position);
    const adjacent = direction < 0 ? resolved.nodeBefore : resolved.nodeAfter;
    if (adjacent?.isText && adjacent.text) {
      const character = direction < 0
        ? Array.from(adjacent.text).at(-1)
        : Array.from(adjacent.text)[0];
      if (character) return position + direction * character.length;
    }
  } catch {
    // Fall through to the nearest valid text position.
  }

  return textCursorPosition(doc, position + direction, direction) ?? position;
}

function collapsedSelectionsAfterEdits(
  transaction: Transaction,
  ranges: EditRange[],
  primaryRange: EditRange,
  association: -1 | 1,
): SecondarySelection[] {
  return ranges
    .filter((range) => range.from !== primaryRange.from || range.to !== primaryRange.to)
    .map((range) => {
      const position = transaction.mapping.map(
        association < 0 ? range.from : range.to,
        association,
      );
      return { anchor: position, head: position };
    });
}

function insertAtAllSelections(
  view: EditorView,
  from: number,
  to: number,
  text: string,
  selections: SecondarySelection[],
) {
  const primaryRange = { from, to };
  const secondaryRanges = selections.map(selectionRange);
  const ranges = uniqueEditRanges([primaryRange, ...secondaryRanges]);
  if (ranges.length < 2) return false;

  const transaction = view.state.tr;
  for (const range of ranges) {
    transaction.insertText(text, range.from, range.to);
  }

  const primaryCaret = clampPosition(
    transaction.doc,
    transaction.mapping.map(from, -1) + text.length,
  );
  const nextSelections = collapsedSelectionsAfterEdits(
    transaction,
    ranges,
    primaryRange,
    1,
  );
  transaction
    .setSelection(TextSelection.near(transaction.doc.resolve(primaryCaret), 1))
    .setMeta(multiCursorKey, {
      type: "set",
      selections: nextSelections,
    } satisfies CursorMeta)
    .setMeta(multiCursorActionMeta, true);
  view.dispatch(transaction.scrollIntoView());
  return true;
}

function pasteAtAllSelections(
  view: EditorView,
  from: number,
  to: number,
  slice: Slice,
  selections: SecondarySelection[],
) {
  const primaryRange = { from, to };
  const ranges = uniqueEditRanges([
    primaryRange,
    ...selections.map(selectionRange),
  ]);
  if (ranges.length < 2) return false;

  const transaction = view.state.tr;
  for (const range of ranges) {
    transaction.replaceRange(range.from, range.to, slice);
  }

  const primaryCaret = clampPosition(
    transaction.doc,
    transaction.mapping.map(to, 1),
  );
  const nextSelections = collapsedSelectionsAfterEdits(
    transaction,
    ranges,
    primaryRange,
    1,
  );
  transaction
    .setSelection(TextSelection.near(transaction.doc.resolve(primaryCaret), 1))
    .setMeta(multiCursorKey, {
      type: "set",
      selections: nextSelections,
    } satisfies CursorMeta)
    .setMeta(multiCursorActionMeta, true);
  view.dispatch(transaction.scrollIntoView());
  return true;
}

function deleteAtAllSelections(
  view: EditorView,
  direction: -1 | 1,
  selections: SecondarySelection[],
) {
  const { selection, doc } = view.state;
  const primaryRange = selection.empty
    ? adjacentTextRange(doc, selection.head, direction)
    : { from: selection.from, to: selection.to };
  const secondaryRanges = selections.map((secondary) => {
    const range = selectionRange(secondary);
    return range.from === range.to
      ? adjacentTextRange(doc, secondary.head, direction)
      : range;
  }).filter((range): range is EditRange => range !== null);
  const ranges = uniqueEditRanges([
    ...(primaryRange ? [primaryRange] : []),
    ...secondaryRanges,
  ]);
  if (ranges.length === 0 || !primaryRange) return false;

  const transaction = view.state.tr;
  for (const range of ranges) {
    transaction.delete(range.from, range.to);
  }

  const primaryCaret = clampPosition(
    transaction.doc,
    transaction.mapping.map(primaryRange.from, -1),
  );
  const nextSelections = collapsedSelectionsAfterEdits(
    transaction,
    ranges,
    primaryRange,
    -1,
  );
  transaction
    .setSelection(TextSelection.near(transaction.doc.resolve(primaryCaret), -1))
    .setMeta(multiCursorKey, {
      type: "set",
      selections: nextSelections,
    } satisfies CursorMeta)
    .setMeta(multiCursorActionMeta, true);
  view.dispatch(transaction.scrollIntoView());
  return true;
}

function splitAtAllSelections(
  view: EditorView,
  selections: SecondarySelection[],
) {
  const primarySelection = view.state.selection;
  const primaryRange = {
    from: primarySelection.from,
    to: primarySelection.to,
  };
  const allRanges = uniqueEditRanges([
    primaryRange,
    ...selections.map(selectionRange),
  ]);
  const transaction = view.state.tr;

  for (const range of allRanges) {
    if (range.from !== range.to) {
      transaction.delete(range.from, range.to);
    }
  }

  const splitPositions = allRanges
    .map((range) => transaction.mapping.map(range.from, -1))
    .sort((left, right) => right - left);
  let changed = false;

  for (const position of splitPositions) {
    if (!canSplit(transaction.doc, position)) continue;
    transaction.split(position);
    changed = true;
  }

  if (!changed) return false;

  const primaryCaret = clampPosition(
    transaction.doc,
    transaction.mapping.map(primaryRange.from, 1),
  );
  const nextSelections = selections.map((selection) => {
    const position = transaction.mapping.map(
      Math.min(selection.anchor, selection.head),
      1,
    );
    return { anchor: position, head: position };
  });
  transaction
    .setSelection(TextSelection.near(transaction.doc.resolve(primaryCaret), 1))
    .setMeta(multiCursorKey, {
      type: "set",
      selections: nextSelections,
    } satisfies CursorMeta)
    .setMeta(multiCursorActionMeta, true);
  view.dispatch(transaction.scrollIntoView());
  return true;
}

interface VisualLine {
  top: number;
  bottom: number;
  center: number;
}

function visibleTextLines(view: EditorView): VisualLine[] {
  const ownerDocument = view.dom.ownerDocument;
  const walker = ownerDocument.createTreeWalker(view.dom, NodeFilter.SHOW_TEXT);
  const range = ownerDocument.createRange();
  const lines: VisualLine[] = [];
  let node: Node | null;

  while ((node = walker.nextNode())) {
    if (!node.textContent) continue;
    range.selectNodeContents(node);

    for (const rect of Array.from(range.getClientRects())) {
      if (rect.height <= 0 || rect.width <= 0) continue;
      const center = (rect.top + rect.bottom) / 2;
      const existing = lines.find((line) => Math.abs(line.center - center) <= 2);

      if (existing) {
        existing.top = Math.min(existing.top, rect.top);
        existing.bottom = Math.max(existing.bottom, rect.bottom);
        existing.center = (existing.top + existing.bottom) / 2;
      } else {
        lines.push({ top: rect.top, bottom: rect.bottom, center });
      }
    }
  }

  return lines.sort((left, right) => left.center - right.center);
}

function selectColumnAt(
  view: EditorView,
  anchorX: number,
  anchorY: number,
  headX: number,
  headY: number,
) {
  const lines = visibleTextLines(view);
  if (lines.length === 0) return false;

  const nearestLineIndex = (y: number) => {
    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    lines.forEach((line, index) => {
      const distance = Math.abs(line.center - y);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    });
    return bestIndex;
  };

  const anchorLine = nearestLineIndex(anchorY);
  const headLine = nearestLineIndex(headY);
  const firstLine = Math.min(anchorLine, headLine);
  const lastLine = Math.max(anchorLine, headLine);
  const leftX = Math.min(anchorX, headX);
  const rightX = Math.max(anchorX, headX);
  const forward = anchorX <= headX;

  const ranges = lines.slice(firstLine, lastLine + 1).flatMap((line) => {
    const leftHit = view.posAtCoords({ left: leftX, top: line.center });
    const rightHit = view.posAtCoords({ left: rightX, top: line.center });
    if (!leftHit || !rightHit) return [];

    const left = textCursorPosition(view.state.doc, leftHit.pos, 1);
    const right = textCursorPosition(view.state.doc, rightHit.pos, -1);
    if (left === null || right === null) return [];

    return [{
      anchor: forward ? left : right,
      head: forward ? right : left,
      center: line.center,
    }];
  });

  if (ranges.length === 0) return false;

  const primaryIndex = ranges.reduce((best, range, index) =>
    Math.abs(range.center - anchorY) < Math.abs(ranges[best]!.center - anchorY)
      ? index
      : best,
  0);
  const primaryRange = ranges[primaryIndex];
  if (!primaryRange) return false;

  try {
    const primary = TextSelection.create(
      view.state.doc,
      primaryRange.anchor,
      primaryRange.head,
    );
    const secondary = ranges
      .filter((_range, index) => index !== primaryIndex)
      .map(({ anchor, head }) => ({ anchor, head }));

    view.dispatch(
      view.state.tr
        .setSelection(primary)
        .setMeta(multiCursorKey, {
          type: "set",
          selections: secondary,
        } satisfies CursorMeta)
        .setMeta(multiCursorActionMeta, true),
    );
    return true;
  } catch {
    return false;
  }
}

function secondarySelectionForPrimary(
  selection: { anchor: number; head: number },
): SecondarySelection {
  return { anchor: selection.anchor, head: selection.head };
}

export const MultiCursor = Extension.create({
  name: "multiCursor",

  addProseMirrorPlugins() {
    let dragCleanup: (() => void) | null = null;
    let altKeyHeld = false;

    const onAltKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Alt") altKeyHeld = false;
    };
    const resetAltKey = () => {
      altKeyHeld = false;
      dragCleanup?.();
      dragCleanup = null;
    };
    return [
      new Plugin<SecondarySelection[]>({
        key: multiCursorKey,
        state: {
          init: () => [],
          apply: (transaction, selections, _oldState, newState) => {
            const meta = transaction.getMeta(multiCursorKey) as CursorMeta | undefined;
            if (meta?.type === "clear") return [];
            if (meta?.type === "set") {
              return normalizeSelections(
                newState.doc,
                meta.selections,
                secondarySelectionForPrimary(newState.selection),
              );
            }

            // Ordinary pointer or keyboard navigation exits multi-cursor mode.
            if (transaction.selectionSet && !transaction.getMeta(multiCursorActionMeta)) {
              return [];
            }

            if (transaction.docChanged) {
              const mapped = selections.map((selection) => {
                const forward = selection.anchor <= selection.head;
                return {
                  anchor: transaction.mapping.map(selection.anchor, forward ? -1 : 1),
                  head: transaction.mapping.map(selection.head, forward ? 1 : -1),
                };
              });
              return normalizeSelections(
                newState.doc,
                mapped,
                secondarySelectionForPrimary(newState.selection),
              );
            }

            return selections;
          },
        },
        props: {
          decorations(state) {
            const selections = multiCursorKey.getState(state) ?? [];
            if (selections.length === 0) return null;

            const decorations = selections.flatMap((selection) => {
              const from = Math.min(selection.anchor, selection.head);
              const to = Math.max(selection.anchor, selection.head);
              const result: Decoration[] = [];

              if (from < to) {
                result.push(
                  Decoration.inline(from, to, { class: "note-multi-selection" }),
                );
              }

              result.push(
                Decoration.widget(
                  selection.head,
                  () => {
                    const caret = document.createElement("span");
                    caret.className = "note-multi-cursor";
                    caret.setAttribute("aria-hidden", "true");
                    return caret;
                  },
                  { side: 1, key: "note-multi-cursor-" + String(selection.anchor) + ":" + String(selection.head) },
                ),
              );
              return result;
            });

            return DecorationSet.create(state.doc, decorations);
          },

          handleDOMEvents: {
            pointerdown(view, rawEvent) {
              const event = rawEvent as PointerEvent;
              const selections = multiCursorKey.getState(view.state) ?? [];
              if (!shouldStartMultiCursorGesture(event.button, event.altKey, altKeyHeld)) {
                if (selections.length > 0) {
                  view.dispatch(
                    view.state.tr.setMeta(multiCursorKey, { type: "clear" } satisfies CursorMeta),
                  );
                }
                return false;
              }

              const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
              if (!hit) return false;
              const anchor = textCursorPosition(view.state.doc, hit.pos);
              if (anchor === null) return false;

              // Intercept the pointer press before ProseMirror/browser selection
              // handling. Alt is sampled at pointerdown, not added after a range
              // has already been selected.
              event.preventDefault();
              view.focus();
              dragCleanup?.();

              const ownerDocument = view.dom.ownerDocument;
              const pointerId = event.pointerId;
              const anchorX = event.clientX;
              const anchorY = event.clientY;
              const columnMode = event.shiftKey;
              const existingSelections = [...selections];
              let head = anchor;
              let moved = false;

              const updateIndependentSelection = (clientX: number, clientY: number) => {
                if (Math.hypot(clientX - anchorX, clientY - anchorY) > 3) moved = true;
                const currentHit = view.posAtCoords({ left: clientX, top: clientY });
                if (currentHit) {
                  const nextHead = textCursorPosition(view.state.doc, currentHit.pos);
                  if (nextHead !== null) head = nextHead;
                }
                if (!moved) return;

                view.dispatch(
                  view.state.tr.setMeta(multiCursorKey, {
                    type: "set",
                    selections: [...existingSelections, { anchor, head }],
                  } satisfies CursorMeta),
                );
              };

              const updateColumnSelection = (clientX: number, clientY: number) => {
                selectColumnAt(view, anchorX, anchorY, clientX, clientY);
              };

              const onPointerMove = (moveEvent: PointerEvent) => {
                if (moveEvent.pointerId !== pointerId) return;
                if (columnMode) {
                  updateColumnSelection(moveEvent.clientX, moveEvent.clientY);
                } else {
                  updateIndependentSelection(moveEvent.clientX, moveEvent.clientY);
                }
              };

              const cleanup = () => {
                ownerDocument.removeEventListener("pointermove", onPointerMove, true);
                ownerDocument.removeEventListener("pointerup", onPointerUp, true);
                ownerDocument.removeEventListener("pointercancel", onPointerCancel, true);
                try {
                  if (view.dom.hasPointerCapture(pointerId)) {
                    view.dom.releasePointerCapture(pointerId);
                  }
                } catch {
                  // Pointer capture may already have been released by the browser.
                }
                if (dragCleanup === cleanup) dragCleanup = null;
              };

              const onPointerCancel = (cancelEvent: PointerEvent) => {
                if (cancelEvent.pointerId === pointerId) cleanup();
              };

              const onPointerUp = (upEvent: PointerEvent) => {
                if (upEvent.pointerId !== pointerId) return;
                if (columnMode) {
                  updateColumnSelection(upEvent.clientX, upEvent.clientY);
                } else {
                  updateIndependentSelection(upEvent.clientX, upEvent.clientY);
                  if (!moved) {
                    const primaryPosition = view.state.selection.head;
                    const next = [...existingSelections];
                    const existing = next.findIndex((selection) =>
                      selection.anchor === anchor && selection.head === anchor,
                    );
                    if (existing >= 0) next.splice(existing, 1);
                    else if (anchor !== primaryPosition) {
                      next.push({ anchor, head: anchor });
                    }

                    view.dispatch(
                      view.state.tr.setMeta(multiCursorKey, {
                        type: "set",
                        selections: next,
                      } satisfies CursorMeta),
                    );
                  }
                }
                cleanup();
              };

              dragCleanup = cleanup;
              ownerDocument.addEventListener("pointermove", onPointerMove, true);
              ownerDocument.addEventListener("pointerup", onPointerUp, true);
              ownerDocument.addEventListener("pointercancel", onPointerCancel, true);
              try {
                view.dom.setPointerCapture(pointerId);
              } catch {
                // Document-level listeners remain as a fallback if capture is unavailable.
              }
              if (columnMode) {
                updateColumnSelection(event.clientX, event.clientY);
              }
              return true;
            },
          },

          handleTextInput(view, from, to, text) {
            const selections = multiCursorKey.getState(view.state) ?? [];
            return selections.length > 0
              ? insertAtAllSelections(view, from, to, text, selections)
              : false;
          },

          handlePaste(view, event, slice) {
            const selections = multiCursorKey.getState(view.state) ?? [];
            if (selections.length === 0) return false;
            const handled = pasteAtAllSelections(
              view,
              view.state.selection.from,
              view.state.selection.to,
              slice,
              selections,
            );
            if (handled) event.preventDefault();
            return handled;
          },

          handleKeyDown(view, event) {
            const selections = multiCursorKey.getState(view.state) ?? [];

            if (event.key === "Escape" && selections.length > 0) {
              view.dispatch(
                view.state.tr.setMeta(multiCursorKey, { type: "clear" } satisfies CursorMeta),
              );
              event.preventDefault();
              return true;
            }

            if (
              event.altKey &&
              event.shiftKey &&
              (event.key === "ArrowUp" || event.key === "ArrowDown")
            ) {
              if (!view.state.selection.empty) return false;
              const direction = event.key === "ArrowUp" ? -1 : 1;
              try {
                const caret = view.coordsAtPos(view.state.selection.head);
                const lineHeight = Math.max(12, caret.bottom - caret.top);
                const hit = view.posAtCoords({
                  left: caret.left,
                  top: (caret.top + caret.bottom) / 2 + direction * lineHeight,
                });
                if (hit) {
                  const target = textCursorPosition(view.state.doc, hit.pos);
                  if (target !== null) {
                    view.dispatch(
                      view.state.tr.setMeta(multiCursorKey, {
                        type: "set",
                        selections: [...selections, { anchor: target, head: target }],
                      } satisfies CursorMeta),
                    );
                    event.preventDefault();
                    return true;
                  }
                }
              } catch {
                // There may be no adjacent visual line at the document boundary.
              }
              return false;
            }

            if (selections.length === 0) return false;

            if (event.key === "Backspace" || event.key === "Delete") {
              const direction = event.key === "Backspace" ? -1 : 1;
              const handled = deleteAtAllSelections(view, direction, selections);
              if (handled) event.preventDefault();
              return handled;
            }

            if (event.key === "Enter") {
              const handled = splitAtAllSelections(view, selections);
              if (handled) event.preventDefault();
              return handled;
            }

            if (
              (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey
            ) {
              const direction = event.key === "ArrowLeft" ? -1 : 1;
              const primarySelection = view.state.selection;
              let primaryAnchor: number;
              let primaryHead: number;

              if (event.shiftKey) {
                primaryAnchor = primarySelection.empty
                  ? primarySelection.head
                  : primarySelection.anchor;
                primaryHead = moveTextPosition(
                  view.state.doc,
                  primarySelection.head,
                  direction,
                );
              } else {
                primaryAnchor = primarySelection.empty
                  ? moveTextPosition(view.state.doc, primarySelection.head, direction)
                  : direction < 0
                    ? Math.min(primarySelection.anchor, primarySelection.head)
                    : Math.max(primarySelection.anchor, primarySelection.head);
                primaryHead = primaryAnchor;
              }

              const nextSecondary = selections.map((selection) => {
                if (event.shiftKey) {
                  return {
                    anchor: selection.anchor,
                    head: moveTextPosition(view.state.doc, selection.head, direction),
                  };
                }

                const collapsed = selection.anchor === selection.head
                  ? moveTextPosition(view.state.doc, selection.head, direction)
                  : direction < 0
                    ? Math.min(selection.anchor, selection.head)
                    : Math.max(selection.anchor, selection.head);
                return { anchor: collapsed, head: collapsed };
              });

              const nextPrimary = TextSelection.create(
                view.state.doc,
                primaryAnchor,
                primaryHead,
              );
              view.dispatch(
                view.state.tr
                  .setSelection(nextPrimary)
                  .setMeta(multiCursorKey, {
                    type: "set",
                    selections: nextSecondary,
                  } satisfies CursorMeta)
                  .setMeta(multiCursorActionMeta, true),
              );
              event.preventDefault();
              return true;
            }

            return false;
          },
        },
        view(view) {
          const ownerDocument = view.dom.ownerDocument;
          const ownerWindow = ownerDocument.defaultView;
          const onAltKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Alt") return;
            altKeyHeld = true;
            // Keep Alt as an editor modifier rather than letting the browser
            // move focus to a native menu before the following pointer drag.
            if (shouldPreventAltMenuShortcut(view.hasFocus(), view.dom.matches(":hover"))) {
              event.preventDefault();
            }
          };
          const onVisibilityChange = () => {
            if (ownerDocument.hidden) resetAltKey();
          };
          ownerDocument.addEventListener("keydown", onAltKeyDown, true);
          ownerDocument.addEventListener("keyup", onAltKeyUp, true);
          ownerWindow?.addEventListener("blur", resetAltKey);
          ownerDocument.addEventListener("visibilitychange", onVisibilityChange);

          return {
            destroy() {
              ownerDocument.removeEventListener("keydown", onAltKeyDown, true);
              ownerDocument.removeEventListener("keyup", onAltKeyUp, true);
              ownerWindow?.removeEventListener("blur", resetAltKey);
              ownerDocument.removeEventListener("visibilitychange", onVisibilityChange);
              dragCleanup?.();
              dragCleanup = null;
              altKeyHeld = false;
            },
          };
        },
      }),
    ];
  },
});

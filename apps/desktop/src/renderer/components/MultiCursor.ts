import { Extension } from "@tiptap/core";
import { type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { canSplit } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

type CursorMeta =
  | { type: "set"; positions: number[] }
  | { type: "clear" };

interface EditRange {
  from: number;
  to: number;
}

const multiCursorKey = new PluginKey<number[]>("noteMultiCursor");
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

function normalizePositions(
  doc: ProseMirrorNode,
  positions: number[],
  primaryPosition?: number,
) {
  return Array.from(new Set(
    positions
      .map((position) => textCursorPosition(doc, position))
      .filter((position): position is number =>
        position !== null && position !== primaryPosition,
      ),
  )).sort((left, right) => left - right);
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

function insertAtAllCursors(
  view: EditorView,
  from: number,
  to: number,
  text: string,
  positions: number[],
) {
  const secondaryRanges = positions
    .filter((position) => from === to || position < from || position > to)
    .map((position) => ({ from: position, to: position }));
  const ranges = uniqueEditRanges([{ from, to }, ...secondaryRanges]);
  if (ranges.length < 2) return false;

  const transaction = view.state.tr;
  for (const range of ranges) {
    transaction.insertText(text, range.from, range.to);
  }

  const primaryCaret = clampPosition(
    transaction.doc,
    transaction.mapping.map(from, -1) + text.length,
  );
  transaction
    .setSelection(TextSelection.near(transaction.doc.resolve(primaryCaret), 1))
    .setMeta(multiCursorActionMeta, true);
  view.dispatch(transaction.scrollIntoView());
  return true;
}

function pasteAtAllCursors(
  view: EditorView,
  from: number,
  to: number,
  slice: Parameters<EditorView["paste"]>[0],
  positions: number[],
) {
  const secondaryRanges = positions
    .filter((position) => from === to || position < from || position > to)
    .map((position) => ({ from: position, to: position }));
  const ranges = uniqueEditRanges([{ from, to }, ...secondaryRanges]);
  if (ranges.length < 2) return false;

  const transaction = view.state.tr;
  for (const range of ranges) {
    transaction.replaceRange(range.from, range.to, slice);
  }

  const primaryCaret = clampPosition(
    transaction.doc,
    transaction.mapping.map(from, 1),
  );
  transaction
    .setSelection(TextSelection.near(transaction.doc.resolve(primaryCaret), 1))
    .setMeta(multiCursorActionMeta, true);
  view.dispatch(transaction.scrollIntoView());
  return true;
}

function deleteAtAllCursors(
  view: EditorView,
  direction: -1 | 1,
  positions: number[],
) {
  const { selection, doc } = view.state;
  const primaryRange = selection.empty
    ? adjacentTextRange(doc, selection.head, direction)
    : { from: selection.from, to: selection.to };
  const secondaryRanges = positions
    .filter((position) =>
      selection.empty ||
      position < selection.from ||
      position > selection.to,
    )
    .map((position) => adjacentTextRange(doc, position, direction))
    .filter((range): range is EditRange => range !== null);
  const ranges = uniqueEditRanges([
    ...(primaryRange ? [primaryRange] : []),
    ...secondaryRanges,
  ]);
  if (ranges.length === 0) return false;

  const transaction = view.state.tr;
  for (const range of ranges) {
    transaction.delete(range.from, range.to);
  }

  const primaryCaret = clampPosition(
    transaction.doc,
    transaction.mapping.map(selection.from, -1),
  );
  transaction
    .setSelection(TextSelection.near(transaction.doc.resolve(primaryCaret), -1))
    .setMeta(multiCursorActionMeta, true);
  view.dispatch(transaction.scrollIntoView());
  return true;
}

function splitAtAllCursors(view: EditorView, positions: number[]) {
  const { selection } = view.state;
  if (!selection.empty) return false;

  const allPositions = Array.from(new Set([selection.head, ...positions]))
    .sort((left, right) => right - left);
  const transaction = view.state.tr;
  let changed = false;

  // Right-to-left splits keep earlier document positions stable.
  for (const position of allPositions) {
    if (!canSplit(transaction.doc, position)) continue;
    transaction.split(position);
    changed = true;
  }

  if (!changed) return false;
  const primaryCaret = clampPosition(
    transaction.doc,
    transaction.mapping.map(selection.head, 1),
  );
  transaction
    .setSelection(TextSelection.near(transaction.doc.resolve(primaryCaret), 1))
    .setMeta(multiCursorActionMeta, true);
  view.dispatch(transaction.scrollIntoView());
  return true;
}

export const MultiCursor = Extension.create({
  name: "multiCursor",

  addProseMirrorPlugins() {
    return [
      new Plugin<number[]>({
        key: multiCursorKey,
        state: {
          init: () => [],
          apply: (transaction, positions, _oldState, newState) => {
            const meta = transaction.getMeta(multiCursorKey) as CursorMeta | undefined;
            if (meta?.type === "clear") return [];
            if (meta?.type === "set") {
              return normalizePositions(
                newState.doc,
                meta.positions,
                newState.selection.head,
              );
            }

            // Ordinary pointer or keyboard navigation exits multi-cursor mode.
            if (transaction.selectionSet && !transaction.getMeta(multiCursorActionMeta)) {
              return [];
            }

            if (transaction.docChanged) {
              return normalizePositions(
                newState.doc,
                positions.map((position) => transaction.mapping.map(position, 1)),
                newState.selection.head,
              );
            }

            return positions;
          },
        },
        props: {
          decorations(state) {
            const positions = multiCursorKey.getState(state) ?? [];
            if (positions.length === 0) return null;

            return DecorationSet.create(
              state.doc,
              positions.map((position) =>
                Decoration.widget(
                  position,
                  () => {
                    const caret = document.createElement("span");
                    caret.className = "note-multi-cursor";
                    caret.setAttribute("aria-hidden", "true");
                    return caret;
                  },
                  { side: 1, key: "note-multi-cursor-" + String(position) },
                ),
              ),
            );
          },

          handleDOMEvents: {
            mousedown(view, event) {
              const positions = multiCursorKey.getState(view.state) ?? [];
              if (event.altKey && event.button === 0) {
                const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
                if (!hit) return false;

                const clickedPosition = textCursorPosition(view.state.doc, hit.pos);
                if (clickedPosition === null) return false;

                event.preventDefault();
                view.focus();

                const primaryPosition = view.state.selection.head;
                const next = [...positions];
                const existing = next.indexOf(clickedPosition);
                if (existing >= 0) next.splice(existing, 1);
                else if (clickedPosition !== primaryPosition) next.push(clickedPosition);

                view.dispatch(
                  view.state.tr.setMeta(multiCursorKey, {
                    type: "set",
                    positions: next,
                  } satisfies CursorMeta),
                );
                return true;
              }

              if (positions.length > 0) {
                view.dispatch(
                  view.state.tr.setMeta(multiCursorKey, { type: "clear" } satisfies CursorMeta),
                );
              }
              return false;
            },
          },

          handleTextInput(view, from, to, text) {
            const positions = multiCursorKey.getState(view.state) ?? [];
            return positions.length > 0
              ? insertAtAllCursors(view, from, to, text, positions)
              : false;
          },

          handlePaste(view, event, slice) {
            const positions = multiCursorKey.getState(view.state) ?? [];
            if (positions.length === 0) return false;
            const handled = pasteAtAllCursors(
              view,
              view.state.selection.from,
              view.state.selection.to,
              slice,
              positions,
            );
            if (handled) event.preventDefault();
            return handled;
          },

          handleKeyDown(view, event) {
            const positions = multiCursorKey.getState(view.state) ?? [];

            if (event.key === "Escape" && positions.length > 0) {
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
                        positions: [...positions, target],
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

            if (positions.length === 0) return false;

            if (event.key === "Backspace" || event.key === "Delete") {
              const direction = event.key === "Backspace" ? -1 : 1;
              const handled = deleteAtAllCursors(view, direction, positions);
              if (handled) event.preventDefault();
              return handled;
            }

            if (event.key === "Enter") {
              const handled = splitAtAllCursors(view, positions);
              if (handled) event.preventDefault();
              return handled;
            }

            if (
              view.state.selection.empty &&
              (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
              !event.shiftKey &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey
            ) {
              const direction = event.key === "ArrowLeft" ? -1 : 1;
              const primary = textCursorPosition(
                view.state.doc,
                view.state.selection.head + direction,
                direction,
              );
              if (primary === null) return false;

              const nextPositions = normalizePositions(
                view.state.doc,
                positions.map((position) =>
                  textCursorPosition(view.state.doc, position + direction, direction) ?? position,
                ),
                primary,
              );
              view.dispatch(
                view.state.tr
                  .setSelection(TextSelection.create(view.state.doc, primary))
                  .setMeta(multiCursorKey, {
                    type: "set",
                    positions: nextPositions,
                  } satisfies CursorMeta)
                  .setMeta(multiCursorActionMeta, true),
              );
              event.preventDefault();
              return true;
            }

            return false;
          },
        },
      }),
    ];
  },
});

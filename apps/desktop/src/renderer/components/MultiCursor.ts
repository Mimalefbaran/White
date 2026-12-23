import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, Selection, TextSelection } from "@tiptap/pm/state";
import { canSplit } from "@tiptap/pm/transform";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

type CursorMeta =
  | { type: "set"; positions: number[] }
  | { type: "clear" };

interface EditRange {
  from: number;
  to: number;
}

const multiCursorKey = new PluginKey<number[]>("noteMultiCursor");
const multiCursorActionMeta = "white:multi-cursor-action";

function clampPosition(doc: Parameters<typeof Selection.near>[0]["doc"], position: number) {
  return Math.max(0, Math.min(doc.content.size, position));
}

function isTextCursorPosition(doc: Parameters<typeof Selection.near>[0]["doc"], position: number) {
  try {
    return doc.resolve(position).parent.inlineContent;
  } catch {
    return false;
  }
}

function normalizePositions(
  doc: Parameters<typeof Selection.near>[0]["doc"],
  positions: number[],
  primaryPosition?: number,
) {
  return Array.from(new Set(positions))
    .filter((position) =>
      Number.isInteger(position) &&
      position !== primaryPosition &&
      position >= 0 &&
      position <= doc.content.size &&
      isTextCursorPosition(doc, position),
    )
    .sort((left, right) => left - right);
}

function getEditRanges(ranges: EditRange[]) {
  const ordered = [...ranges]
    .filter((range) => range.from >= 0 && range.to >= range.from)
    .sort((left, right) => left.from - right.from || left.to - right.to);
  const unique: EditRange[] = [];

  for (const range of ordered) {
    const previous = unique[unique.length - 1];
    if (previous && range.from < previous.to) continue;
    if (previous && range.from === previous.from && range.to === previous.to) continue;
    unique.push(range);
  }

  return unique.sort((left, right) => right.from - left.from);
}

function adjacentTextRange(
  doc: Parameters<typeof Selection.near>[0]["doc"],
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

function movePosition(
  doc: Parameters<typeof Selection.near>[0]["doc"],
  position: number,
  direction: -1 | 1,
) {
  const target = clampPosition(doc, position + direction);
  return Selection.near(doc.resolve(target), direction).head;
}

function insertAtAllCursors(
  view: Parameters<NonNullable<ConstructorParameters<typeof Plugin>[0]["props"]>["handleTextInput"]>[0],
  from: number,
  to: number,
  text: string,
  positions: number[],
) {
  const extraRanges = positions
    .filter((position) => position < from || position > to)
    .map((position) => ({ from: position, to: position }));
  const ranges = getEditRanges([{ from, to }, ...extraRanges]);
  if (ranges.length <= 1) return false;

  const transaction = view.state.tr;
  for (const range of ranges) transaction.insertText(text, range.from, range.to);

  const mainCaret = clampPosition(
    transaction.doc,
    transaction.mapping.map(from, -1) + text.length,
  );
  transaction
    .setSelection(Selection.near(transaction.doc.resolve(mainCaret), 1))
    .setMeta(multiCursorActionMeta, true);
  view.dispatch(transaction.scrollIntoView());
  return true;
}

function deleteAtAllCursors(
  view: Parameters<NonNullable<ConstructorParameters<typeof Plugin>[0]["props"]>["handleKeyDown"]>[0],
  direction: -1 | 1,
  positions: number[],
) {
  const { selection, doc } = view.state;
  const primaryRange = selection.empty
    ? adjacentTextRange(doc, selection.head, direction)
    : { from: selection.from, to: selection.to };
  const secondaryRanges = positions
    .map((position) => adjacentTextRange(doc, position, direction))
    .filter((range): range is EditRange => range !== null);
  const ranges = getEditRanges([
    ...(primaryRange ? [primaryRange] : []),
    ...secondaryRanges,
  ]);
  if (ranges.length === 0) return false;

  const transaction = view.state.tr;
  for (const range of ranges) transaction.delete(range.from, range.to);

  const mainCaret = clampPosition(transaction.doc, transaction.mapping.map(selection.from, -1));
  transaction
    .setSelection(Selection.near(transaction.doc.resolve(mainCaret), -1))
    .setMeta(multiCursorActionMeta, true);
  view.dispatch(transaction.scrollIntoView());
  return true;
}

function splitAtAllCursors(
  view: Parameters<NonNullable<ConstructorParameters<typeof Plugin>[0]["props"]>["handleKeyDown"]>[0],
  positions: number[],
) {
  const { selection, doc } = view.state;
  if (!selection.empty) return false;

  const allPositions = Array.from(new Set([selection.head, ...positions]))
    .sort((left, right) => right - left);
  const transaction = view.state.tr;
  let changed = false;

  for (const position of allPositions) {
    if (!canSplit(transaction.doc, position)) continue;
    transaction.split(position);
    changed = true;
  }

  if (!changed) return false;
  const mainCaret = clampPosition(transaction.doc, transaction.mapping.map(selection.head, 1));
  transaction
    .setSelection(Selection.near(transaction.doc.resolve(mainCaret), 1))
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
              return normalizePositions(newState.doc, meta.positions, newState.selection.head);
            }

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

                event.preventDefault();
                const current = view.state.selection.head;
                const next = [...positions];
                const existing = next.indexOf(hit.pos);
                if (existing >= 0) next.splice(existing, 1);
                else if (hit.pos !== current) next.push(hit.pos);

                view.dispatch(view.state.tr.setMeta(multiCursorKey, {
                  type: "set",
                  positions: next,
                } satisfies CursorMeta));
                return true;
              }

              if (positions.length > 0) {
                view.dispatch(view.state.tr.setMeta(multiCursorKey, { type: "clear" } satisfies CursorMeta));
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

          handleKeyDown(view, event) {
            const positions = multiCursorKey.getState(view.state) ?? [];

            if (event.key === "Escape" && positions.length > 0) {
              view.dispatch(view.state.tr.setMeta(multiCursorKey, { type: "clear" } satisfies CursorMeta));
              event.preventDefault();
              return true;
            }

            if (
              event.altKey &&
              event.shiftKey &&
              (event.key === "ArrowUp" || event.key === "ArrowDown")
            ) {
              const direction = event.key === "ArrowUp" ? -1 : 1;
              try {
                const caret = view.coordsAtPos(view.state.selection.head);
                const lineHeight = Math.max(12, caret.bottom - caret.top);
                const hit = view.posAtCoords({
                  left: caret.left,
                  top: (caret.top + caret.bottom) / 2 + direction * lineHeight,
                });
                if (hit) {
                  const next = normalizePositions(
                    view.state.doc,
                    [...positions, hit.pos],
                    view.state.selection.head,
                  );
                  view.dispatch(view.state.tr.setMeta(multiCursorKey, {
                    type: "set",
                    positions: next,
                  } satisfies CursorMeta));
                  event.preventDefault();
                  return true;
                }
              } catch {
                // A vertical target may not exist at the top or bottom of the editor.
              }
              return false;
            }

            if (positions.length === 0) return false;

            if (event.key === "Backspace") {
              const handled = deleteAtAllCursors(view, -1, positions);
              if (handled) event.preventDefault();
              return handled;
            }

            if (event.key === "Delete") {
              const handled = deleteAtAllCursors(view, 1, positions);
              if (handled) event.preventDefault();
              return handled;
            }

            if (event.key === "Enter") {
              const handled = splitAtAllCursors(view, positions);
              if (handled) event.preventDefault();
              return handled;
            }

            if (
              (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
              !event.shiftKey &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey
            ) {
              const direction = event.key === "ArrowLeft" ? -1 : 1;
              const primary = movePosition(view.state.doc, view.state.selection.head, direction);
              const nextPositions = normalizePositions(
                view.state.doc,
                positions.map((position) => movePosition(view.state.doc, position, direction)),
                primary,
              );
              view.dispatch(
                view.state.tr
                  .setSelection(Selection.near(view.state.doc.resolve(primary), direction))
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

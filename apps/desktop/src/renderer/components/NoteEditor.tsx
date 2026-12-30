import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import {
  Extension,
  Mark,
  Node as TiptapNode,
  mergeAttributes,
  type Editor,
} from "@tiptap/core";
import { Document } from "@tiptap/extension-document";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Text } from "@tiptap/extension-text";
import { Bold } from "@tiptap/extension-bold";
import { HorizontalRule } from "@tiptap/extension-horizontal-rule";
import { UniqueID } from "@tiptap/extension-unique-id";
import { TrailingNode, UndoRedo } from "@tiptap/extensions";
import { createUuidV7Generator, type NotePageImage, type PMNode } from "@kos/domain";
import { MathExpression } from "./MathExpression";
import { MultiCursor } from "./MultiCursor";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { calculatePageImageTextWraps, type PageImageTextWrap } from "./page-image-text-flow";
import { getRenderedPageImageX } from "./page-image-bounds";
import { splitListItem } from "@tiptap/pm/schema-list";
import { goToNextCell, tableEditing } from "@tiptap/pm/tables";
import { Fragment, Slice } from "@tiptap/pm/model";
import { parseMarkdownDocumentWithTables } from "./markdown-table-paste";
import { getNoteDirection } from "../note-direction";

const newBlockId = createUuidV7Generator({
  nowMs: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
});

function sameWraps(a: PageImageTextWrap[], b: PageImageTextWrap[]): boolean {
  return a.length === b.length && a.every((item, index) => {
    const other = b[index];
    if (other === undefined) return false;

    return item.id === other.id &&
      item.side === other.side &&
      item.top === other.top &&
      item.position === other.position &&
      item.marginTop === other.marginTop &&
      item.width === other.width &&
      item.height === other.height &&
      item.shapeOutside === other.shapeOutside;
  });
}

function resolveImageFlowAnchor(
  view: Editor["view"],
  wrap: PageImageTextWrap,
  textRect: DOMRect,
  pairedAtSameY: boolean,
): PageImageTextWrap {
  const targetTop = textRect.top + wrap.top;
  const laneOffset = Math.min(
    Math.max(1, wrap.width + 2),
    Math.max(1, textRect.width - 1),
  );
  const targetX = pairedAtSameY
    ? textRect.left + textRect.width / 2
    : wrap.side === "left"
      ? textRect.left + laneOffset
      : textRect.right - laneOffset;
  const positionAtDropY = view.posAtCoords({
    left: Math.min(textRect.right - 1, Math.max(textRect.left + 1, targetX)),
    top: targetTop + 1,
  });

  let position = positionAtDropY?.pos ?? view.state.doc.content.size;
  position = Math.max(0, Math.min(view.state.doc.content.size, position));

  // A float must precede the entire text block, not a cursor position halfway
  // through a line. Otherwise the text before the widget keeps its old line
  // layout and is painted underneath the higher-layer image.
  try {
    const resolved = view.state.doc.resolve(position);
    let isInsideTable = false;

    // Tables are indivisible layout blocks. Never put the float inside a cell:
    // anchor it after the table so the table itself is neither reflowed nor
    // covered by an image dropped in the table's lower whitespace.
    for (let depth = resolved.depth; depth > 0; depth -= 1) {
      const role = (resolved.node(depth).type.spec as { tableRole?: string }).tableRole;
      if (role === "table") {
        position = resolved.after(depth);
        isInsideTable = true;
        break;
      }
    }

    if (!isInsideTable) {
      for (let depth = resolved.depth; depth > 0; depth -= 1) {
        if (resolved.node(depth).isTextblock) {
          position = resolved.before(depth);
          break;
        }
      }
    }
  } catch {
    // Keep the clamped position; the next document transaction remeasures it.
  }

  let anchorTop = targetTop;
  try {
    anchorTop = view.coordsAtPos(position).top;
  } catch {
    // If the browser cannot resolve a caret rectangle, keep the target position.
  }

  return {
    ...wrap,
    position,
    marginTop: Math.max(0, targetTop - anchorTop),
  };
}

function createImageFlowExtension(wrapsRef: { current: PageImageTextWrap[] }) {
  const pluginKey = new PluginKey("noteImageTextFlow");
  const extension = Extension.create({
    name: "noteImageTextFlow",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: pluginKey,
          props: {
            decorations(state) {
              const decorations = wrapsRef.current.map((wrap) =>
                Decoration.widget(wrap.position ?? 0, () => {
                  const spacer = document.createElement("span");
                  spacer.className = "note-body__image-exclusion";
                  spacer.setAttribute("aria-hidden", "true");
                  spacer.style.display = "block";
                  spacer.style.cssFloat = wrap.side;
                  spacer.style.width = `${wrap.width}px`;
                  spacer.style.height = `${wrap.height}px`;
                  spacer.style.margin = "0";
                  spacer.style.marginTop = `${wrap.marginTop ?? wrap.top}px`;
                  spacer.style.shapeOutside = wrap.shapeOutside;
                  spacer.style.visibility = "hidden";
                  spacer.style.pointerEvents = "none";
                  spacer.style.userSelect = "none";
                  return spacer;
                }, {
                  key: [
                    wrap.id,
                    wrap.side,
                    wrap.top,
                    wrap.position ?? 0,
                    wrap.marginTop ?? wrap.top,
                    wrap.width,
                    wrap.height,
                    wrap.shapeOutside,
                  ].join(":"),
                  side: -1,
                }),
              );
              return DecorationSet.create(state.doc, decorations);
            },
          },
        }),
      ];
    },
  });

  return { extension, pluginKey };
}


const ItalicMark = Mark.create({
  name: "italic",
  parseHTML: () => [{ tag: "em" }, { tag: "i" }],
  renderHTML: ({ HTMLAttributes }) => ["em", HTMLAttributes, 0],
  addKeyboardShortcuts() {
    return {
      "Mod-i": () => this.editor.commands.toggleMark(this.name),
    };
  },
});

const UnderlineMark = Mark.create({
  name: "underline",
  parseHTML: () => [{ tag: "u" }],
  renderHTML: ({ HTMLAttributes }) => ["u", HTMLAttributes, 0],
  addKeyboardShortcuts() {
    return {
      "Mod-u": () => this.editor.commands.toggleMark(this.name),
    };
  },
});

const StrikeMark = Mark.create({
  name: "strike",
  parseHTML: () => [{ tag: "s" }, { tag: "del" }, { tag: "strike" }],
  renderHTML: ({ HTMLAttributes }) => ["s", HTMLAttributes, 0],
});

const HighlightMark = Mark.create({
  name: "highlight",
  addAttributes() {
    return {
      color: {
        default: "rgba(204, 169, 79, 0.38)",
        parseHTML: (element) =>
          element.getAttribute("data-highlight-color") ??
          element.style.backgroundColor ??
          "rgba(204, 169, 79, 0.38)",
        renderHTML: (attributes) => ({
          "data-highlight-color": attributes.color,
          style: attributes.color ? `background-color: ${attributes.color}` : "",
        }),
      },
    };
  },
  parseHTML: () => [{ tag: "mark[data-highlight]" }],
  renderHTML: ({ HTMLAttributes }) => [
    "mark",
    mergeAttributes(HTMLAttributes, { "data-highlight": "true", class: "note-highlight" }),
    0,
  ],
});

const CommentMark = Mark.create({
  name: "comment",
  // Typing immediately beside an annotation should not silently extend it.
  inclusive: false,
  addAttributes() {
    return {
      comment: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-comment") ?? "",
        renderHTML: (attributes) => ({
          "data-comment": attributes.comment,
          title: attributes.comment,
        }),
      },
      commentId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-comment-id"),
        renderHTML: (attributes) =>
          attributes.commentId ? { "data-comment-id": attributes.commentId } : {},
      },
      author: {
        default: "You",
        parseHTML: (element) => element.getAttribute("data-comment-author") ?? "You",
        renderHTML: (attributes) => ({ "data-comment-author": attributes.author ?? "You" }),
      },
      createdAt: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-comment-created-at") ?? "",
        renderHTML: (attributes) => ({ "data-comment-created-at": attributes.createdAt ?? "" }),
      },
      replies: {
        default: [],
        parseHTML: (element) => {
          const raw = element.getAttribute("data-comment-replies");
          if (!raw) return [];
          try {
            const parsed: unknown = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        },
        renderHTML: (attributes) => ({
          "data-comment-replies": JSON.stringify(attributes.replies ?? []),
        }),
      },
      resolved: {
        default: false,
        parseHTML: (element) => element.getAttribute("data-comment-resolved") === "true",
        renderHTML: (attributes) => ({
          "data-comment-resolved": String(Boolean(attributes.resolved)),
        }),
      },
    };
  },
  parseHTML: () => [{ tag: "span[data-comment]" }],
  renderHTML: ({ HTMLAttributes }) => [
    "span",
    mergeAttributes(HTMLAttributes, { class: "note-comment" }),
    0,
  ],
});

const LinkMark = Mark.create({
  name: "link",
  inclusive: false,
  addAttributes() {
    return {
      href: {
        default: null,
        parseHTML: (element) => element.getAttribute("href"),
        renderHTML: (attributes) => (attributes.href ? { href: attributes.href } : {}),
      },
    };
  },
  parseHTML: () => [{ tag: "a[href]" }],
  renderHTML: ({ HTMLAttributes }) => [
    "a",
    mergeAttributes(HTMLAttributes, {
      class: "note-link",
      target: "_blank",
      rel: "noopener noreferrer",
    }),
    0,
  ],
});

const InlineCodeMark = Mark.create({
  name: "code",
  code: true,
  parseHTML: () => [{ tag: "code" }],
  renderHTML: ({ HTMLAttributes }) => [
    "code",
    mergeAttributes(HTMLAttributes, { class: "note-inline-code" }),
    0,
  ],
});

const MathMark = Mark.create({
  name: "math",
  parseHTML: () => [{ tag: "span[data-math]" }],
  renderHTML: ({ HTMLAttributes }) => [
    "span",
    mergeAttributes(HTMLAttributes, { "data-math": "true", class: "math-inline" }),
    0,
  ],
});

const DropCapMark = Mark.create({
  name: "dropCap",
  inclusive: false,
  parseHTML: () => [{ tag: "span[data-drop-cap='true']" }],
  renderHTML: ({ HTMLAttributes }) => [
    "span",
    mergeAttributes(HTMLAttributes, {
      "data-drop-cap": "true",
      class: "note-drop-cap",
    }),
    0,
  ],
});

const Heading = TiptapNode.create({
  name: "heading",
  group: "block",
  content: "inline*",
  defining: true,
  addAttributes() {
    return {
      level: {
        default: 1,
        parseHTML: (element) => Number(element.tagName.slice(1)) || 1,
        renderHTML: (attributes) => ({ "data-level": attributes.level }),
      },
    };
  },
  parseHTML: () => [
    { tag: "h1", attrs: { level: 1 } },
    { tag: "h2", attrs: { level: 2 } },
    { tag: "h3", attrs: { level: 3 } },
    { tag: "h4", attrs: { level: 4 } },
    { tag: "h5", attrs: { level: 5 } },
    { tag: "h6", attrs: { level: 6 } },
  ],
  renderHTML: ({ node, HTMLAttributes }) => [
    "h" + String(node.attrs.level),
    mergeAttributes(HTMLAttributes, { dir: "auto" }),
    0,
  ],
});

const Blockquote = TiptapNode.create({
  name: "blockquote",
  group: "block",
  content: "block+",
  defining: true,
  parseHTML: () => [{ tag: "blockquote" }],
  renderHTML: ({ HTMLAttributes }) => [
    "blockquote",
    mergeAttributes(HTMLAttributes),
    0,
  ],
});

const ListItem = TiptapNode.create({
  name: "listItem",
  content: "paragraph block*",
  defining: true,
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const view = this.editor.view;
        const itemType = view.state.schema.nodes.listItem;
        return itemType
          ? splitListItem(itemType)(view.state, view.dispatch)
          : false;
      },
    };
  },
  parseHTML: () => [{ tag: "li:not([data-type='taskItem'])" }],
  renderHTML: ({ HTMLAttributes }) => ["li", mergeAttributes(HTMLAttributes), 0],
});

const BulletList = TiptapNode.create({
  name: "bulletList",
  group: "block",
  content: "listItem+",
  parseHTML: () => [
    { tag: "ul[data-type='bulletList']" },
    { tag: "ul:not([data-type])" },
  ],
  renderHTML: ({ HTMLAttributes }) => [
    "ul",
    mergeAttributes(HTMLAttributes, { "data-type": "bulletList" }),
    0,
  ],
});

const OrderedList = TiptapNode.create({
  name: "orderedList",
  group: "block",
  content: "listItem+",
  addAttributes() {
    return {
      start: {
        default: 1,
        parseHTML: (element) => Number(element.getAttribute("start")) || 1,
        renderHTML: (attributes) => (attributes.start === 1 ? {} : { start: attributes.start }),
      },
    };
  },
  parseHTML: () => [
    { tag: "ol[data-type='orderedList']" },
    { tag: "ol:not([data-type])" },
  ],
  renderHTML: ({ HTMLAttributes }) => [
    "ol",
    mergeAttributes(HTMLAttributes, { "data-type": "orderedList" }),
    0,
  ],
});

const TableRoles = Extension.create({
  name: "tableRoles",
  extendNodeSchema(extension) {
    const roles: Record<string, string> = {
      table: "table",
      tableRow: "row",
      tableCell: "cell",
      tableHeader: "header",
    };
    const tableRole = roles[extension.name];
    return tableRole ? { tableRole } : {};
  },
});

const TableRow = TiptapNode.create({
  name: "tableRow",
  content: "(tableCell | tableHeader)+",
  parseHTML: () => [{ tag: "tr" }],
  renderHTML: ({ HTMLAttributes }) => ["tr", mergeAttributes(HTMLAttributes), 0],
});

function createTableCellExtension(
  name: "tableCell" | "tableHeader",
  tag: "td" | "th",
  tableRole: "cell" | "header",
) {
  return TiptapNode.create({
    name,
    content: "block+",
    isolating: true,
    addAttributes() {
      return {
        colspan: {
          default: 1,
          parseHTML: (element) => Number(element.getAttribute("colspan")) || 1,
          renderHTML: (attributes) => attributes.colspan > 1
            ? { colspan: attributes.colspan }
            : {},
        },
        rowspan: {
          default: 1,
          parseHTML: (element) => Number(element.getAttribute("rowspan")) || 1,
          renderHTML: (attributes) => attributes.rowspan > 1
            ? { rowspan: attributes.rowspan }
            : {},
        },
        colwidth: {
          default: null,
          parseHTML: (element) => {
            const raw = element.getAttribute("data-colwidth");
            if (!raw) return null;
            const widths = raw.split(",").map((value) => Number(value));
            return widths.length > 0 && widths.every((width) => Number.isFinite(width) && width > 0)
              ? widths
              : null;
          },
          renderHTML: (attributes) => Array.isArray(attributes.colwidth) && attributes.colwidth.length > 0
            ? { "data-colwidth": attributes.colwidth.join(",") }
            : {},
        },
      };
    },
    parseHTML: () => [{ tag }],
    renderHTML: ({ HTMLAttributes }) => [tag, mergeAttributes(HTMLAttributes), 0],
  });
}

const TableCell = createTableCellExtension("tableCell", "td", "cell");
const TableHeader = createTableCellExtension("tableHeader", "th", "header");

const Table = TiptapNode.create({
  name: "table",
  group: "block",
  content: "tableRow+",
  isolating: true,
  parseHTML: () => [{
    tag: "table",
    contentElement: (element) => element.querySelector("tbody") ?? element,
  }],
  renderHTML: ({ HTMLAttributes }) => [
    "table",
    mergeAttributes(HTMLAttributes, { class: "note-table" }),
    ["tbody", 0],
  ],
  addProseMirrorPlugins() {
    return [tableEditing()];
  },
  addKeyboardShortcuts() {
    return {
      Tab: () => {
        const { state, view } = this.editor;
        return goToNextCell(1)(state, view.dispatch);
      },
      "Shift-Tab": () => {
        const { state, view } = this.editor;
        return goToNextCell(-1)(state, view.dispatch);
      },
    };
  },
});

const TASK_CHECK_STYLES = ["circle", "square", "check"] as const;
type TaskCheckStyle = (typeof TASK_CHECK_STYLES)[number];

const TASK_CHECK_STYLE_LABELS: Record<TaskCheckStyle, string> = {
  circle: "Circle",
  square: "Square",
  check: "Checkmark",
};

function isTaskCheckStyle(value: unknown): value is TaskCheckStyle {
  return typeof value === "string" && TASK_CHECK_STYLES.includes(value as TaskCheckStyle);
}

const TaskItem = TiptapNode.create({
  name: "taskItem",
  content: "paragraph block*",
  defining: true,
  addAttributes() {
    return {
      checked: {
        default: false,
        keepOnSplit: false,
        parseHTML: (element) => element.getAttribute("data-checked") === "true",
        renderHTML: (attributes) => ({ "data-checked": String(Boolean(attributes.checked)) }),
      },
      checkStyle: {
        default: "circle",
        parseHTML: (element) => {
          const value = element.getAttribute("data-check-style");
          return isTaskCheckStyle(value) ? value : "circle";
        },
        renderHTML: (attributes) => ({
          "data-check-style": isTaskCheckStyle(attributes.checkStyle)
            ? attributes.checkStyle
            : "circle",
        }),
      },
    };
  },
  addKeyboardShortcuts() {
    return {
      // TaskItem uses a custom NodeView and its own node type, so the standard
      // ListItem Enter shortcut (which targets "listItem") cannot split it.
      Enter: () => {
        const view = this.editor.view;
        const itemType = view.state.schema.nodes.taskItem;
        if (!itemType) return false;

        // ProseMirror's splitListItem copies the source item's attributes.
        // For checklists, the new task must always start unchecked even when
        // the item being split was already completed.
        return splitListItem(itemType)(view.state, (transaction) => {
          const $from = transaction.selection.$from;
          let taskDepth = $from.depth;
          while (taskDepth > 0 && $from.node(taskDepth).type !== itemType) {
            taskDepth -= 1;
          }

          if (taskDepth > 0) {
            const taskPosition = $from.before(taskDepth);
            const splitItem = transaction.doc.nodeAt(taskPosition);
            if (splitItem?.type === itemType) {
              transaction.setNodeMarkup(taskPosition, itemType, {
                ...splitItem.attrs,
                checked: false,
              });
            }
          }

          view.dispatch(transaction);
        });
      },
    };
  },
  parseHTML: () => [{ tag: "li[data-type='taskItem']" }],
  renderHTML: ({ node, HTMLAttributes }) => [
    "li",
    mergeAttributes(HTMLAttributes, {
      "data-type": "taskItem",
      "data-checked": String(Boolean(node.attrs.checked)),
      "data-check-style": isTaskCheckStyle(node.attrs.checkStyle)
        ? node.attrs.checkStyle
        : "circle",
    }),
    0,
  ],
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let currentNode = node;
      let menuOpen = false;

      const dom = document.createElement("li");
      dom.className = "task-list__item";

      const markerWrap = document.createElement("span");
      markerWrap.className = "task-list__marker-wrap";
      markerWrap.contentEditable = "false";

      const checkbox = document.createElement("button");
      checkbox.type = "button";
      checkbox.className = "task-list__checkbox";
      checkbox.setAttribute("role", "checkbox");
      checkbox.setAttribute("aria-haspopup", "menu");
      checkbox.setAttribute("aria-expanded", "false");
      checkbox.contentEditable = "false";

      const contentDOM = document.createElement("div");
      contentDOM.className = "task-list__content";

      const menu = document.createElement("div");
      menu.className = "task-list__style-menu";
      menu.setAttribute("role", "menu");
      menu.setAttribute("aria-label", "Checklist style");
      menu.hidden = true;
      menu.contentEditable = "false";

      const styleButtons = new Map<TaskCheckStyle, HTMLButtonElement>();

      const positionMenu = () => {
        if (!menu.isConnected || !checkbox.isConnected) return;
        const checkboxRect = checkbox.getBoundingClientRect();
        const menuRect = menu.getBoundingClientRect();
        const preferredTop = checkboxRect.bottom + 4;
        const top = preferredTop + menuRect.height <= window.innerHeight - 8
          ? preferredTop
          : Math.max(8, checkboxRect.top - menuRect.height - 4);
        const left = Math.min(
          Math.max(8, checkboxRect.left),
          Math.max(8, window.innerWidth - menuRect.width - 8),
        );
        menu.style.top = `${top}px`;
        menu.style.left = `${left}px`;
      };

      const setNodeAttributes = (attributes: Record<string, unknown>) => {
        if (editor.isDestroyed) return;

        const nodeId = currentNode.attrs.id;
        let position: number | undefined;
        try {
          const currentPosition = getPos();
          if (typeof currentPosition === "number") position = currentPosition;
        } catch {
          // A right-click can cause ProseMirror to rebuild this NodeView while
          // its menu remains open. Resolve the item again by its stable ID.
        }

        const doc = editor.state.doc;
        if (typeof position === "number") {
          const nodeAtPosition = doc.nodeAt(position);
          if (
            !nodeAtPosition ||
            nodeAtPosition.type !== currentNode.type ||
            (typeof nodeId === "string" && nodeAtPosition.attrs.id !== nodeId)
          ) position = undefined;
        }

        if (typeof position !== "number" && typeof nodeId === "string" && nodeId) {
          doc.descendants((candidate, candidatePosition) => {
            if (candidate.type === currentNode.type && candidate.attrs.id === nodeId) {
              position = candidatePosition;
              return false;
            }
            return true;
          });
        }

        if (typeof position !== "number") return;
        const latestNode = doc.nodeAt(position);
        if (!latestNode || latestNode.type !== currentNode.type) return;

        editor.view.dispatch(
          editor.state.tr.setNodeMarkup(position, latestNode.type, {
            ...latestNode.attrs,
            ...attributes,
          }),
        );
      };

      const closeMenu = () => {
        if (!menuOpen) return;
        menuOpen = false;
        menu.hidden = true;
        menu.remove();
        checkbox.setAttribute("aria-expanded", "false");
        const taskNodeId = menu.dataset.taskId;
        if (taskNodeId) {
          document.querySelectorAll<HTMLButtonElement>(".task-list__checkbox").forEach((candidate) => {
            if (candidate.dataset.taskNodeId === taskNodeId) {
              candidate.setAttribute("aria-expanded", "false");
            }
          });
        }
        document.removeEventListener("click", onDocumentClick, true);
        document.removeEventListener("keydown", onDocumentKeyDown, true);
        window.removeEventListener("resize", positionMenu);
        window.removeEventListener("scroll", positionMenu, true);
        menu.removeEventListener("keydown", onMenuKeyDown);
        for (const option of styleButtons.values()) {
          option.removeEventListener("pointerdown", onControlPointerDown);
          option.removeEventListener("mousedown", onControlMouseDown);
        }
      };

      const onDocumentClick = (event: MouseEvent) => {
        // A context-menu gesture does not produce a primary click. Only a
        // real left-click outside the checklist or its menu dismisses it.
        if (event.button !== 0) return;

        const path = event.composedPath();
        if (path.includes(dom) || path.includes(menu)) return;

        const target = event.target;
        if (
          target instanceof Node &&
          !dom.contains(target) &&
          !menu.contains(target)
        ) {
          closeMenu();
        }
      };

      const onDocumentKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          closeMenu();
          if (checkbox.isConnected) checkbox.focus();
        }
      };

      const focusSelectedMenuOption = () => {
        const options = Array.from(styleButtons.values());
        const selected = options.find((option) => option.getAttribute("aria-checked") === "true");
        (selected ?? options[0])?.focus();
      };

      const onMenuKeyDown = (event: KeyboardEvent) => {
        const options = Array.from(styleButtons.values());
        if (options.length === 0) return;

        const activeIndex = options.indexOf(document.activeElement as HTMLButtonElement);
        let nextIndex: number | null = null;

        if (event.key === "ArrowDown") nextIndex = (activeIndex + 1 + options.length) % options.length;
        else if (event.key === "ArrowUp") nextIndex = (activeIndex - 1 + options.length) % options.length;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = options.length - 1;
        else if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          options[activeIndex]?.click();
          return;
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closeMenu();
          if (checkbox.isConnected) checkbox.focus();
          return;
        } else if (event.key === "Tab") {
          // Let the browser move focus naturally, but don't leave a stale menu
          // open after keyboard users tab out of it.
          closeMenu();
          return;
        }

        if (nextIndex !== null) {
          event.preventDefault();
          options[nextIndex]?.focus();
        }
      };

      const onCheckboxKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
        event.preventDefault();
        event.stopPropagation();
        openMenu();
      };

      const openMenu = (focusOption = true) => {
        if (menuOpen) return;
        menuOpen = true;
        // Render outside ProseMirror's editable DOM so menu interactions never
        // change the text selection or cause the task item's NodeView to redraw.
        const taskNodeId = typeof currentNode.attrs.id === "string"
          ? currentNode.attrs.id
          : "";
        menu.dataset.taskId = taskNodeId;
        document.body.append(menu);
        menu.hidden = false;
        positionMenu();
        checkbox.setAttribute("aria-expanded", "true");
        document.addEventListener("click", onDocumentClick, true);
        document.addEventListener("keydown", onDocumentKeyDown, true);
        window.addEventListener("resize", positionMenu);
        window.addEventListener("scroll", positionMenu, true);
        // Moving focus out of the editor while opening from a mouse
        // context-menu can cause the owning note view to unmount. Keep mouse
        // focus on the checkbox; keyboard invocation can focus the options.
        if (focusOption) focusSelectedMenuOption();
      };

      const syncState = () => {
        const checked = Boolean(currentNode.attrs.checked);
        const style = isTaskCheckStyle(currentNode.attrs.checkStyle)
          ? currentNode.attrs.checkStyle
          : "circle";

        dom.dataset.checked = String(checked);
        dom.dataset.checkStyle = style;
        checkbox.dataset.checked = String(checked);
        checkbox.dataset.checkStyle = style;
        const taskNodeId = typeof currentNode.attrs.id === "string"
          ? currentNode.attrs.id
          : "";
        checkbox.dataset.taskNodeId = taskNodeId;
        const matchingOpenMenu = taskNodeId
          ? Array.from(document.querySelectorAll<HTMLElement>(".task-list__style-menu"))
              .some((candidate) => candidate.dataset.taskId === taskNodeId && !candidate.hidden)
          : false;
        checkbox.setAttribute("aria-expanded", String(menuOpen || matchingOpenMenu));
        checkbox.setAttribute("aria-checked", String(checked));
        checkbox.setAttribute(
          "aria-label",
          checked ? "Mark task as not done" : "Mark task as done",
        );
        checkbox.title = "Click to toggle; right-click for checklist styles";

        for (const [styleName, button] of styleButtons) {
          const selected = styleName === style;
          button.setAttribute("aria-checked", String(selected));
          button.classList.toggle("is-active", selected);
        }
      };

      const onCheckboxClick = (event: MouseEvent) => {
        // Right-click opens the checklist style menu and must not also toggle
        // the checkbox or trigger a ProseMirror NodeView update.
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        setNodeAttributes({ checked: !Boolean(currentNode.attrs.checked) });
      };

      const onCheckboxContextMenu = (event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        openMenu(false);
      };

      const onControlPointerDown = (event: PointerEvent) => {
        // Keep ProseMirror's editor-level pointer handler from moving the
        // text selection when a checklist control is being activated.
        // Do not preventDefault here so the native click event still fires.
        event.stopPropagation();
      };

      const onControlMouseDown = (event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
      };

      checkbox.addEventListener("pointerdown", onControlPointerDown);
      checkbox.addEventListener("mousedown", onControlMouseDown);
      checkbox.addEventListener("click", onCheckboxClick);
      checkbox.addEventListener("contextmenu", onCheckboxContextMenu);
      checkbox.addEventListener("keydown", onCheckboxKeyDown);
      menu.addEventListener("keydown", onMenuKeyDown);

      for (const style of TASK_CHECK_STYLES) {
        const option = document.createElement("button");
        option.type = "button";
        option.className = "task-list__style-option";
        option.setAttribute("role", "menuitemradio");
        option.setAttribute("aria-checked", "false");

        const preview = document.createElement("span");
        preview.className = "task-list__style-preview";
        preview.dataset.checkStyle = style;
        preview.setAttribute("aria-hidden", "true");

        const label = document.createElement("span");
        label.textContent = TASK_CHECK_STYLE_LABELS[style];

        option.append(preview, label);
        option.addEventListener("pointerdown", onControlPointerDown);
        option.addEventListener("mousedown", onControlMouseDown);
        option.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          setNodeAttributes({ checkStyle: style });
          closeMenu();
          if (checkbox.isConnected) checkbox.focus();
        });
        styleButtons.set(style, option);
        menu.append(option);
      }

      markerWrap.append(checkbox);
      dom.append(markerWrap, contentDOM);
      syncState();

      return {
        dom,
        contentDOM,
        update(updatedNode) {
          if (updatedNode.type !== currentNode.type) return false;
          currentNode = updatedNode;
          syncState();
          return true;
        },
        destroy() {
          // Keep the body-level menu alive if ProseMirror rebuilds this NodeView
          // during the right-click gesture. Its own outside-click/Escape handlers
          // will close it, and option actions resolve the task item by stable ID.
          if (!menuOpen) {
            closeMenu();
            menu.removeEventListener("keydown", onMenuKeyDown);
            for (const option of styleButtons.values()) {
              option.removeEventListener("pointerdown", onControlPointerDown);
              option.removeEventListener("mousedown", onControlMouseDown);
            }
          }
          checkbox.removeEventListener("pointerdown", onControlPointerDown);
          checkbox.removeEventListener("mousedown", onControlMouseDown);
          checkbox.removeEventListener("click", onCheckboxClick);
          checkbox.removeEventListener("contextmenu", onCheckboxContextMenu);
          checkbox.removeEventListener("keydown", onCheckboxKeyDown);
        },
      };
    };
  },
});
const TaskList = TiptapNode.create({
  name: "taskList",
  group: "block",
  content: "taskItem+",
  parseHTML: () => [{ tag: "ul[data-type='taskList']" }],
  renderHTML: ({ HTMLAttributes }) => [
    "ul",
    mergeAttributes(HTMLAttributes, { "data-type": "taskList" }),
    0,
  ],
});

const TextAlignment = Extension.create({
  name: "textAlignment",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          textAlign: {
            default: "left",
            parseHTML: (element) => element.style.textAlign || "left",
            renderHTML: (attributes) =>
              attributes.textAlign && attributes.textAlign !== "left"
                ? { style: "text-align: " + attributes.textAlign }
                : {},
          },
        },
      },
    ];
  },
});

interface NoteEditorProps {
  initialDoc: PMNode;
  direction: "rtl" | "ltr";
  images: NotePageImage[];
  pageRef: RefObject<HTMLDivElement | null>;
  /** Re-measure when content above the editor changes its vertical position. */
  layoutVersion: string;
  onChange: (doc: PMNode) => void;
  onEditorReady: (editor: Editor | null) => void;
}

/**
 * The note body and its persisted Tiptap schema. Every block keeps a stable
 * UUIDv7 id; inline formatting is stored as ordinary ProseMirror marks/nodes.
 */
export function NoteEditor({ initialDoc, direction, images, pageRef, layoutVersion, onChange, onEditorReady }: NoteEditorProps) {
  const wrapsRef = useRef<PageImageTextWrap[]>([]);
  const imagesRef = useRef(images);
  const measureRef = useRef<() => void>(() => {});
  imagesRef.current = images;
  const { extension: imageFlowExtension, pluginKey } = useMemo(
    () => createImageFlowExtension(wrapsRef),
    [],
  );
  const extensions = useMemo(() => [
      MultiCursor,
      Document,
      Paragraph.configure({ HTMLAttributes: { dir: "auto" } }),
      Heading,
      Blockquote,
      BulletList,
      OrderedList,
      TableRoles,
      Table,
      TableRow,
      TableCell,
      TableHeader,
      ListItem,
      TaskList,
      TaskItem,
      Text,
      Bold,
      ItalicMark,
      UnderlineMark,
      StrikeMark,
      HighlightMark,
      CommentMark,
      LinkMark,
      MathExpression,
      InlineCodeMark,
      MathMark,
      DropCapMark,
      TextAlignment,
      HorizontalRule,
      UndoRedo,
      TrailingNode,
      UniqueID.configure({
        types: [
          "paragraph",
          "heading",
          "blockquote",
          "bulletList",
          "orderedList",
          "listItem",
          "taskList",
          "taskItem",
          "horizontalRule",
          "table",
        ],
        attributeName: "id",
        generateID: () => newBlockId(),
      }),
      imageFlowExtension,
    ], [imageFlowExtension]);

  const editor = useEditor({
    extensions,
    content: initialDoc,
    editorProps: {
      handlePaste: (view, event) => {
        const markdown = event.clipboardData?.getData("text/plain") ?? "";
        const content = parseMarkdownDocumentWithTables(markdown);
        if (!content?.length) return false;

        try {
          const nodes = content.map((block) => view.state.schema.nodeFromJSON(block));
          const pastedSlice = new Slice(Fragment.fromArray(nodes), 0, 0);
          event.preventDefault();
          view.dispatch(view.state.tr.replaceSelection(pastedSlice).scrollIntoView());
          return true;
        } catch {
          // Invalid or unsupported pasted content falls back to ProseMirror's
          // normal clipboard parser rather than interrupting the paste.
          return false;
        }
      },
      attributes: {
        class: "note-body",
        dir: direction,
        spellcheck: "false",
        "aria-label": "Note body",
      },
    },
    onUpdate: ({ editor: ed }) => {
      const doc = ed.getJSON() as PMNode;
      // Update the editable root before the browser places the next caret.
      // React's state/effect cycle is too late for the first character in a
      // newly RTL note or paragraph.
      ed.view.dom.setAttribute("dir", getNoteDirection(doc));
      onChange(doc);
    },
  });

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    // Keep ProseMirror's live DOM in sync when the note's first strong character changes.
    editor.view.dom.setAttribute("dir", direction);
  }, [editor, direction]);

  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed) return;

    const measure = () => {
      const page = pageRef.current;
      const textRoot = editor.view.dom;
      if (!page || !textRoot.isConnected) return;

      const pageRect = page.getBoundingClientRect();
      const main = page.closest<HTMLElement>(".main");
      const mainRect = main?.getBoundingClientRect();
      const boundsInput = main && mainRect
        ? {
            pageLeft: pageRect.left,
            pageWidth: page.clientWidth,
            pageHeight: page.clientHeight,
            mainLeft: mainRect.left,
            mainClientLeft: main.clientLeft,
            mainClientWidth: main.clientWidth,
          }
        : null;

      // Mirror PageImageElement's render-only X clamp. Using image.x here
      // would make text flow ignore a frame that has moved to the visible edge
      // on 760px/600px layouts and allow text to run behind that image.
      const flowImages = imagesRef.current.map((image) => {
        if (image.banner || !boundsInput) return image;
        const renderedX = getRenderedPageImageX(
          image.x,
          image.width,
          image.height,
          boundsInput,
        );
        return renderedX === image.x ? image : { ...image, x: renderedX };
      });
      const textRect = textRoot.getBoundingClientRect();
      const calculatedWraps = calculatePageImageTextWraps(
        flowImages,
        pageRect,
        textRect,
      );
      const next = calculatedWraps.map((wrap) => {
        const pairedAtSameY = calculatedWraps.some((other) =>
          other.id !== wrap.id && Math.abs(other.top - wrap.top) < 1,
        );
        return resolveImageFlowAnchor(editor.view, wrap, textRect, pairedAtSameY);
      });

      if (!sameWraps(wrapsRef.current, next)) {
        wrapsRef.current = next;
        editor.view.dispatch(editor.state.tr.setMeta(pluginKey, "refresh-image-wraps"));
      }
    };

    measureRef.current = measure;
    measure();

    let pendingMeasureFrame: number | null = null;
    const scheduleMeasure = () => {
      if (pendingMeasureFrame !== null) return;
      pendingMeasureFrame = window.requestAnimationFrame(() => {
        pendingMeasureFrame = null;
        measure();
      });
    };
    const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) scheduleMeasure();
    };
    editor.on("transaction", onTransaction);

    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleMeasure);
    if (observer && pageRef.current) {
      observer.observe(pageRef.current);
      const main = pageRef.current.closest<HTMLElement>(".main");
      if (main) observer.observe(main);
    }
    if (observer) observer.observe(editor.view.dom);
    window.addEventListener("resize", scheduleMeasure);

    return () => {
      observer?.disconnect();
      editor.off("transaction", onTransaction);
      if (pendingMeasureFrame !== null) window.cancelAnimationFrame(pendingMeasureFrame);
      window.removeEventListener("resize", scheduleMeasure);
      measureRef.current = () => {};
    };
  }, [editor, pageRef, layoutVersion, pluginKey]);

  // Recalculate when image geometry changes, without recreating the observer.
  useLayoutEffect(() => {
    measureRef.current();
  }, [images]);

  useEffect(() => {
    onEditorReady(editor);
    return () => {
      onEditorReady(null);
      editor?.destroy();
    };
  }, [editor, onEditorReady]);

  return <EditorContent editor={editor} className="note-editor" />;
}

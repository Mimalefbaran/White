import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import {
  Extension,
  Mark,
  Node as TiptapNode,
  mergeAttributes,
  type Editor,
} from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { liftListItem, wrapInList } from "@tiptap/pm/schema-list";
import type { SoftwareCommandId } from "./CommandPalette";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { Document } from "@tiptap/extension-document";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Text } from "@tiptap/extension-text";
import { Bold } from "@tiptap/extension-bold";
import { HorizontalRule } from "@tiptap/extension-horizontal-rule";
import { UniqueID } from "@tiptap/extension-unique-id";
import { TrailingNode, UndoRedo } from "@tiptap/extensions";
import { createUuidV7Generator, type PMNode } from "@kos/domain";
import { MathExpression } from "./MathExpression";
import { MultiCursor } from "./MultiCursor";
import { findSearchHighlightRanges, type SearchHighlightRange } from "../search-highlight";

const newBlockId = createUuidV7Generator({
  nowMs: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
});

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
    mergeAttributes(HTMLAttributes),
    0,
  ],
});

const Blockquote = TiptapNode.create({
  name: "blockquote",
  group: "block",
  content: "block+",
  defining: true,
  parseHTML: () => [{ tag: "blockquote" }],
  renderHTML: ({ HTMLAttributes }) => ["blockquote", mergeAttributes(HTMLAttributes), 0],
});

const ListItem = TiptapNode.create({
  name: "listItem",
  content: "paragraph block*",
  defining: true,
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

interface SearchHighlightDecorationMeta {
  ranges: readonly SearchHighlightRange[];
  activeIndex: number;
}

const searchHighlightPluginKey = new PluginKey<DecorationSet>("noteSearchHighlight");

const SearchHighlight = Extension.create({
  name: "searchHighlight",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: searchHighlightPluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply(transaction, current) {
            const highlight = transaction.getMeta(searchHighlightPluginKey) as
              | SearchHighlightDecorationMeta
              | undefined;
            if (highlight) {
              return DecorationSet.create(
                transaction.doc,
                highlight.ranges.map(({ from, to }, index) =>
                  Decoration.inline(from, to, {
                    class: index === highlight.activeIndex
                      ? "note-search-highlight note-search-highlight--active"
                      : "note-search-highlight",
                  }),
                ),
              );
            }
            return current.map(transaction.mapping, transaction.doc);
          },
        },
        props: {
          decorations(state) {
            return searchHighlightPluginKey.getState(state) ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

type PaletteListName = "bulletList" | "orderedList" | "taskList";

function getActivePaletteList(editor: Editor): PaletteListName | null {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name;
    if (name === "bulletList" || name === "orderedList" || name === "taskList") {
      return name;
    }
  }
  return null;
}

function togglePaletteList(editor: Editor, listName: PaletteListName) {
  const activeList = getActivePaletteList(editor);
  const activeItemName = activeList === "taskList" ? "taskItem" : "listItem";
  const activeItemType = editor.state.schema.nodes[activeItemName];

  if (activeList === listName) {
    if (!activeItemType) return;
    editor.chain().focus()
      .command(({ state, dispatch }) => liftListItem(activeItemType)(state, dispatch))
      .run();
    return;
  }

  if (activeList && activeList !== "taskList" && listName !== "taskList") {
    editor.chain().focus().command(({ state, dispatch }) => {
      const targetType = state.schema.nodes[listName];
      if (!targetType) return false;
      const { $from } = state.selection;
      for (let depth = $from.depth; depth > 0; depth -= 1) {
        const node = $from.node(depth);
        if (node.type.name !== activeList) continue;
        if (dispatch) dispatch(state.tr.setNodeMarkup($from.before(depth), targetType, node.attrs));
        return true;
      }
      return false;
    }).run();
    return;
  }

  if (activeList && activeItemType) {
    const lifted = editor.chain().focus()
      .command(({ state, dispatch }) => liftListItem(activeItemType)(state, dispatch))
      .run();
    if (!lifted) return;
  }

  editor.chain().focus().command(({ state, dispatch }) => {
    const targetType = state.schema.nodes[listName];
    return targetType ? wrapInList(targetType)(state, dispatch) : false;
  }).run();
}

function togglePaletteDropCap(editor: Editor) {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const paragraph = $from.node(depth);
    if (paragraph.type.name !== "paragraph") continue;

    const paragraphStart = $from.before(depth);
    const ranges: Array<{ from: number; to: number; active: boolean }> = [];
    paragraph.descendants((node, offset) => {
      if (ranges.length > 0 || !node.isText || !node.text) return;
      const firstText = /\\S/u.exec(node.text);
      if (!firstText) return;
      const character = Array.from(node.text.slice(firstText.index))[0];
      if (!character) return;
      const from = paragraphStart + 1 + offset + firstText.index;
      ranges.push({
        from,
        to: from + character.length,
        active: node.marks.some((mark) => mark.type.name === "dropCap"),
      });
    });

    const range = ranges[0];
    if (!range) return;
    const markType = editor.state.schema.marks.dropCap;
    if (!markType) return;
    const transaction = editor.state.tr;
    if (range.active) transaction.removeMark(range.from, range.to, markType);
    else transaction.addMark(range.from, range.to, markType.create());
    editor.view.dispatch(transaction.scrollIntoView());
    return;
  }
}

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
  onChange: (doc: PMNode) => void;
  onEditorReady: (editor: Editor | null) => void;
  searchHighlight: { query: string; requestId: number; activeIndex: number } | null;
  onSearchMatchCountChange: (query: string, count: number) => void;
}

/**
 * The note body and its persisted Tiptap schema. Every block keeps a stable
 * UUIDv7 id; inline formatting is stored as ordinary ProseMirror marks/nodes.
 */
export function NoteEditor({
  initialDoc,
  onChange,
  onEditorReady,
  searchHighlight,
  onSearchMatchCountChange,
}: NoteEditorProps) {
  const editor = useEditor({
    extensions: [
      MultiCursor,
      SearchHighlight,
      Document,
      Paragraph.configure({ HTMLAttributes: { dir: "auto" } }),
      Heading,
      Blockquote,
      BulletList,
      OrderedList,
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
        ],
        attributeName: "id",
        generateID: () => newBlockId(),
      }),
    ],
    content: initialDoc,
    editorProps: {
      attributes: { class: "note-body", spellcheck: "false", "aria-label": "Note body" },
      handleKeyDown: (view, event) => {
        if (
          event.key === "/" &&
          view.state.selection.empty &&
          view.state.selection.$from.parent.isTextblock &&
          view.state.selection.$from.parent.textContent.trim().length === 0
        ) {
          window.dispatchEvent(new CustomEvent("kos:open-command-palette"));
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => onChange(ed.getJSON() as PMNode),
  });

  useEffect(() => {
    if (!editor) return;
    let singleMatchTimeout: number | undefined;

    const clearHighlights = () => {
      if (singleMatchTimeout !== undefined) {
        window.clearTimeout(singleMatchTimeout);
        singleMatchTimeout = undefined;
      }
      if (!editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.setMeta(searchHighlightPluginKey, {
          ranges: [],
          activeIndex: 0,
        } satisfies SearchHighlightDecorationMeta));
      }
    };

    const updateHighlights = () => {
      if (singleMatchTimeout !== undefined) {
        window.clearTimeout(singleMatchTimeout);
        singleMatchTimeout = undefined;
      }
      if (!searchHighlight?.query.trim()) {
        clearHighlights();
        return;
      }

      const ranges = findSearchHighlightRanges(editor.state.doc, searchHighlight.query);
      onSearchMatchCountChange(searchHighlight.query, ranges.length);
      const activeIndex = ranges.length > 0
        ? Math.min(Math.max(searchHighlight.activeIndex, 0), ranges.length - 1)
        : 0;

      editor.view.dispatch(editor.state.tr.setMeta(searchHighlightPluginKey, {
        ranges,
        activeIndex,
      } satisfies SearchHighlightDecorationMeta));

      if (ranges.length === 0) return;
      const activeRange = ranges[activeIndex]!;
      const startNode = editor.view.domAtPos(activeRange.from).node;
      const target = startNode.nodeType === Node.ELEMENT_NODE
        ? startNode as Element
        : startNode.parentElement;
      const activeHighlight = target?.closest(".note-search-highlight") ?? target;
      activeHighlight?.scrollIntoView({
        block: "center",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });

      // A single match is a brief confirmation; multiple matches remain
      // available for navigation until the query changes or the panel closes.
      if (ranges.length === 1) {
        singleMatchTimeout = window.setTimeout(clearHighlights, 2400);
      }
    };

    updateHighlights();
    editor.on("update", updateHighlights);
    return () => {
      editor.off("update", updateHighlights);
      clearHighlights();
    };
  }, [
    editor,
    searchHighlight?.query,
    searchHighlight?.requestId,
    searchHighlight?.activeIndex,
    onSearchMatchCountChange,
  ]);

  useEffect(() => {
    if (!editor) return;
    const runCommand = (event: Event) => {
      const command = (event as CustomEvent<SoftwareCommandId>).detail;
      const chain = editor.chain().focus();
      switch (command) {
        case "search":
          return;
        case "bold":
          chain.toggleBold().run();
          break;
        case "italic":
          chain.toggleMark("italic").run();
          break;
        case "underline":
          chain.toggleMark("underline").run();
          break;
        case "strikethrough":
          chain.toggleMark("strike").run();
          break;
        case "highlight":
          chain.toggleMark("highlight", { color: "rgba(204, 169, 79, 0.38)" }).run();
          break;
        case "inline-code":
          chain.toggleMark("code").run();
          break;
        case "heading-1":
        case "heading-2":
        case "heading-3":
        case "heading-4":
        case "heading-5":
        case "heading-6": {
          const level = Number(command.slice("heading-".length));
          chain.setNode("heading", { level }).run();
          break;
        }
        case "blockquote":
          chain.toggleWrap("blockquote").run();
          break;
        case "bullet-list":
          togglePaletteList(editor, "bulletList");
          break;
        case "numbered-list":
          togglePaletteList(editor, "orderedList");
          break;
        case "checklist":
          togglePaletteList(editor, "taskList");
          break;
        case "align-left":
        case "align-center":
        case "align-right":
        case "align-justify": {
          const textAlign = command.slice("align-".length);
          const nodeName = editor.isActive("heading") ? "heading" : "paragraph";
          chain.updateAttributes(nodeName, { textAlign }).run();
          break;
        }
        case "drop-cap":
          togglePaletteDropCap(editor);
          break;
        case "undo":
          chain.undo().run();
          break;
        case "redo":
          chain.redo().run();
          break;
        case "divider":
          chain.setHorizontalRule().run();
          break;
      }
    };
    window.addEventListener("kos:editor-command", runCommand);
    return () => window.removeEventListener("kos:editor-command", runCommand);
  }, [editor]);

  useEffect(() => {
    onEditorReady(editor);
    return () => {
      onEditorReady(null);
      editor?.destroy();
    };
  }, [editor, onEditorReady]);

  return <EditorContent editor={editor} className="note-editor" />;
}

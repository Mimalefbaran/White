import { useEffect } from "react";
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
import { createUuidV7Generator, type PMNode } from "@kos/domain";
import { MathExpression } from "./MathExpression";

const newBlockId = createUuidV7Generator({
  nowMs: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
});

const ItalicMark = Mark.create({
  name: "italic",
  parseHTML: () => [{ tag: "em" }, { tag: "i" }],
  renderHTML: ({ HTMLAttributes }) => ["em", HTMLAttributes, 0],
});

const UnderlineMark = Mark.create({
  name: "underline",
  parseHTML: () => [{ tag: "u" }],
  renderHTML: ({ HTMLAttributes }) => ["u", HTMLAttributes, 0],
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
    };
  },
  parseHTML: () => [{ tag: "li[data-type='taskItem']" }],
  renderHTML: ({ node, HTMLAttributes }) => [
    "li",
    mergeAttributes(HTMLAttributes, {
      "data-type": "taskItem",
      "data-checked": String(Boolean(node.attrs.checked)),
    }),
    0,
  ],
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let currentNode = node;
      const dom = document.createElement("li");
      dom.className = "task-list__item";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "task-list__checkbox";
      checkbox.setAttribute("aria-label", "Toggle task completion");
      checkbox.contentEditable = "false";

      const contentDOM = document.createElement("div");
      contentDOM.className = "task-list__content";

      const syncCheckedState = () => {
        const checked = Boolean(currentNode.attrs.checked);
        checkbox.checked = checked;
        dom.dataset.checked = String(checked);
      };

      const onCheckboxChange = () => {
        const position = typeof getPos === "function" ? getPos() : undefined;
        if (typeof position !== "number") return;

        const nextAttrs = {
          ...currentNode.attrs,
          checked: checkbox.checked,
        };
        editor.view.dispatch(
          editor.state.tr.setNodeMarkup(position, currentNode.type, nextAttrs),
        );
      };

      checkbox.addEventListener("change", onCheckboxChange);
      dom.append(checkbox, contentDOM);
      syncCheckedState();

      return {
        dom,
        contentDOM,
        update(updatedNode) {
          if (updatedNode.type !== currentNode.type) return false;
          currentNode = updatedNode;
          syncCheckedState();
          return true;
        },
        destroy() {
          checkbox.removeEventListener("change", onCheckboxChange);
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
  onChange: (doc: PMNode) => void;
  onEditorReady: (editor: Editor | null) => void;
}

/**
 * The note body and its persisted Tiptap schema. Every block keeps a stable
 * UUIDv7 id; inline formatting is stored as ordinary ProseMirror marks/nodes.
 */
export function NoteEditor({ initialDoc, onChange, onEditorReady }: NoteEditorProps) {
  const editor = useEditor({
    extensions: [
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
    },
    onUpdate: ({ editor: ed }) => onChange(ed.getJSON() as PMNode),
  });

  useEffect(() => {
    onEditorReady(editor);
    return () => {
      onEditorReady(null);
      editor?.destroy();
    };
  }, [editor, onEditorReady]);

  return <EditorContent editor={editor} className="note-editor" />;
}

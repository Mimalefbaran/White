import { useState } from "react";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  ArrowRight,
  Bold,
  Braces,
  Eraser,
  Highlighter,
  Heading1,
  Italic,
  Link,
  List,
  ListChecks,
  ListMinus,
  ListOrdered,
  ListPlus,
  MessageSquare,
  MoreVertical,
  Quote,
  Redo2,
  Sigma,
  Strikethrough,
  Underline as UnderlineIcon,
  Undo2,
} from "lucide-react";
import { liftListItem, sinkListItem, wrapInList } from "@tiptap/pm/schema-list";
import type { ReactNode } from "react";

type ListName = "bulletList" | "orderedList" | "taskList";
const LIST_NAMES: ListName[] = ["bulletList", "orderedList", "taskList"];

interface EditingToolbarProps {
  editor: Editor | null;
}

const EMPTY_TOOLBAR_STATE = {
  heading1: false,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  highlight: false,
  comment: false,
  blockquote: false,
  bulletList: false,
  orderedList: false,
  taskList: false,
  link: false,
  code: false,
  canUndo: false,
  canRedo: false,
  activeList: null as ListName | null,
  alignment: "left",
};

interface ToolButtonProps {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  shortcut?: string;
}

function ToolButton({
  label,
  icon,
  onClick,
  active = false,
  disabled = false,
  shortcut,
}: ToolButtonProps) {
  return (
    <button
      type="button"
      className={active ? "editing-toolbar__button is-active" : "editing-toolbar__button"}
      aria-label={label}
      aria-pressed={active}
      title={shortcut ? label + " (" + shortcut + ")" : label}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {icon}
    </button>
  );
}

function activeListName(editor: Editor): ListName | null {
  return LIST_NAMES.find((name) => editor.isActive(name)) ?? null;
}

function toggleList(editor: Editor, listName: ListName) {
  const activeList = activeListName(editor);

  if (activeList === listName) {
    const itemName = listName === "taskList" ? "taskItem" : "listItem";
    const itemType = editor.schema.nodes[itemName];
    if (!itemType) return;

    editor
      .chain()
      .focus()
      .command(({ state, dispatch }) => liftListItem(itemType)(state, dispatch))
      .run();
    return;
  }

  // Bullet and ordered lists share listItem nodes, so switching between them
  // only needs to change the wrapping node and preserves every list item id.
  if (
    activeList &&
    activeList !== "taskList" &&
    listName !== "taskList"
  ) {
    editor
      .chain()
      .focus()
      .command(({ state, dispatch }) => {
        const targetType = state.schema.nodes[listName];
        if (!targetType) return false;

        const { $from } = state.selection;
        for (let depth = $from.depth; depth > 0; depth -= 1) {
          const node = $from.node(depth);
          if (node.type.name !== activeList) continue;
          if (dispatch) {
            // Preserve the stable block id and any list-specific attributes
            // when changing only the list container type.
            dispatch(state.tr.setNodeMarkup($from.before(depth), targetType, node.attrs));
          }
          return true;
        }
        return false;
      })
      .run();
    return;
  }

  // Task items use a separate node type. Lift the current item before
  // wrapping it in the target list so the persisted document stays valid.
  if (activeList) {
    const currentItemName = activeList === "taskList" ? "taskItem" : "listItem";
    const currentItemType = editor.schema.nodes[currentItemName];
    if (!currentItemType) return;

    const lifted = editor
      .chain()
      .focus()
      .command(({ state, dispatch }) => liftListItem(currentItemType)(state, dispatch))
      .run();
    if (!lifted) return;
  }

  editor
    .chain()
    .focus()
    .command(({ state, dispatch }) => {
      const targetType = state.schema.nodes[listName];
      return targetType ? wrapInList(targetType)(state, dispatch) : false;
    })
    .run();
}

function changeIndent(editor: Editor, direction: "increase" | "decrease") {
  const itemName = editor.isActive("taskList") ? "taskItem" : "listItem";
  const itemType = editor.schema.nodes[itemName];
  if (!itemType) return;

  const command = direction === "increase" ? sinkListItem(itemType) : liftListItem(itemType);
  editor.chain().focus().command(({ state, dispatch }) => command(state, dispatch)).run();
}

function moveToAdjacentBlock(editor: Editor, direction: -1 | 1) {
  const blocks: Array<{ from: number; to: number }> = [];
  editor.state.doc.descendants((node, position) => {
    if (node.isTextblock) {
      blocks.push({
        from: position + 1,
        to: position + node.nodeSize - 1,
      });
    }
  });

  if (blocks.length === 0) return;

  const selectionPosition = editor.state.selection.from;
  let currentIndex = blocks.findIndex(
    (block) => selectionPosition >= block.from && selectionPosition <= block.to,
  );
  if (currentIndex < 0) currentIndex = direction > 0 ? -1 : blocks.length;

  const target = blocks[currentIndex + direction];
  if (!target) return;
  editor.chain().focus().setTextSelection(target.from).run();
}

function cycleTextAlignment(editor: Editor) {
  const nodeName = editor.isActive("heading") ? "heading" : "paragraph";
  const current = editor.getAttributes(nodeName).textAlign as string | undefined;
  const alignments = ["left", "center", "right", "justify"];
  const index = alignments.indexOf(current ?? "left");
  const next = alignments[(index + 1) % alignments.length] ?? "left";
  editor.chain().focus().updateAttributes(nodeName, { textAlign: next }).run();
}

function applyLink(editor: Editor) {
  const currentHref = editor.getAttributes("link").href as string | null | undefined;
  const entered = window.prompt("Enter a link URL", currentHref ?? "https://");
  if (entered === null) return;

  const trimmed = entered.trim();
  if (!trimmed) {
    editor.chain().focus().unsetMark("link").run();
    return;
  }

  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
    ? trimmed
    : "https://" + trimmed;

  let href: string;
  try {
    const parsed = new URL(candidate);
    if (!["http:", "https:", "mailto:", "tel:"].includes(parsed.protocol)) {
      window.alert("Only http, https, mailto and tel links are supported.");
      return;
    }
    href = parsed.toString();
  } catch {
    window.alert("Enter a valid link URL.");
    return;
  }

  if (editor.state.selection.empty) {
    editor
      .chain()
      .focus()
      .insertContent({
        type: "text",
        text: trimmed,
        marks: [{ type: "link", attrs: { href } }],
      })
      .run();
  } else {
    editor.chain().focus().setMark("link", { href }).run();
  }
}

function addComment(editor: Editor) {
  if (editor.state.selection.empty) {
    window.alert("Select some text before adding a comment.");
    return;
  }
  const comment = window.prompt("Comment");
  if (comment === null || comment.trim() === "") return;
  editor.chain().focus().setMark("comment", { comment: comment.trim() }).run();
}

function insertMath(editor: Editor) {
  const expression = window.prompt("Enter a LaTeX expression");
  if (expression === null || expression.trim() === "") return;
  editor
    .chain()
    .focus()
    .insertContent({
      type: "text",
      text: expression.trim(),
      marks: [{ type: "math" }],
    })
    .run();
}

function clearFormatting(editor: Editor) {
  editor.chain().focus().unsetAllMarks().clearNodes().run();
}

export function EditingToolbar({ editor }: EditingToolbarProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const state = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => ({
      heading1: Boolean(currentEditor?.isActive("heading", { level: 1 })),
      bold: Boolean(currentEditor?.isActive("bold")),
      italic: Boolean(currentEditor?.isActive("italic")),
      underline: Boolean(currentEditor?.isActive("underline")),
      strike: Boolean(currentEditor?.isActive("strike")),
      highlight: Boolean(currentEditor?.isActive("highlight")),
      comment: Boolean(currentEditor?.isActive("comment")),
      blockquote: Boolean(currentEditor?.isActive("blockquote")),
      bulletList: Boolean(currentEditor?.isActive("bulletList")),
      orderedList: Boolean(currentEditor?.isActive("orderedList")),
      taskList: Boolean(currentEditor?.isActive("taskList")),
      link: Boolean(currentEditor?.isActive("link")),
      code: Boolean(currentEditor?.isActive("code")),
      canUndo: Boolean(currentEditor?.can().undo()),
      canRedo: Boolean(currentEditor?.can().redo()),
      activeList: currentEditor ? activeListName(currentEditor) : null,
      alignment: currentEditor
        ? (currentEditor.getAttributes(
            currentEditor.isActive("heading") ? "heading" : "paragraph",
          ).textAlign as string | undefined) ?? "left"
        : "left",
    }),
  }) ?? EMPTY_TOOLBAR_STATE;
  const hasList = state.activeList !== null;
  const alignment = state.alignment;

  return (
    <div className="editing-toolbar" role="toolbar" aria-label="Note editing toolbar">
      <div className="editing-toolbar__navigation" aria-label="Block navigation">
        <ToolButton
          label="Previous block"
          icon={<ArrowLeft size={18} strokeWidth={2} />}
          disabled={!editor}
          onClick={() => editor && moveToAdjacentBlock(editor, -1)}
        />
        <ToolButton
          label="Next block"
          icon={<ArrowRight size={18} strokeWidth={2} />}
          disabled={!editor}
          onClick={() => editor && moveToAdjacentBlock(editor, 1)}
        />
      </div>

      <div className="editing-toolbar__tools">
        <div className="editing-toolbar__group" aria-label="History">
          <ToolButton
            label="Undo"
            shortcut="Ctrl/Cmd + Z"
            icon={<Undo2 size={19} />}
            disabled={!editor || !state.canUndo}
            onClick={() => editor?.chain().focus().undo().run()}
          />
          <ToolButton
            label="Redo"
            shortcut="Ctrl/Cmd + Shift + Z"
            icon={<Redo2 size={19} />}
            disabled={!editor || !state.canRedo}
            onClick={() => editor?.chain().focus().redo().run()}
          />
        </div>

        <span className="editing-toolbar__separator" />

        <div className="editing-toolbar__group" aria-label="Text formatting">
          <ToolButton
            label="Heading 1"
            icon={<Heading1 size={19} />}
            active={state.heading1}
            disabled={!editor}
            onClick={() => {
              if (!editor) return;
              const chain = editor.chain().focus();
              if (editor.isActive("heading", { level: 1 })) {
                chain.setNode("paragraph").run();
              } else {
                chain.setNode("heading", { level: 1 }).run();
              }
            }}
          />
          <ToolButton
            label="Bold"
            shortcut="Ctrl/Cmd + B"
            icon={<Bold size={19} />}
            active={state.bold}
            disabled={!editor}
            onClick={() => editor?.chain().focus().toggleBold().run()}
          />
          <ToolButton
            label="Italic"
            shortcut="Ctrl/Cmd + I"
            icon={<Italic size={19} />}
            active={state.italic}
            disabled={!editor}
            onClick={() => editor?.chain().focus().toggleMark("italic").run()}
          />
          <ToolButton
            label="Underline"
            shortcut="Ctrl/Cmd + U"
            icon={<UnderlineIcon size={19} />}
            active={state.underline}
            disabled={!editor}
            onClick={() => editor?.chain().focus().toggleMark("underline").run()}
          />
          <ToolButton
            label="Strikethrough"
            icon={<Strikethrough size={19} />}
            active={state.strike}
            disabled={!editor}
            onClick={() => editor?.chain().focus().toggleMark("strike").run()}
          />
          <ToolButton
            label="Highlight"
            icon={<Highlighter size={18} />}
            active={state.highlight}
            disabled={!editor}
            onClick={() => editor?.chain().focus().toggleMark("highlight").run()}
          />
          <ToolButton
            label="Comment"
            icon={<MessageSquare size={18} />}
            active={state.comment}
            disabled={!editor}
            onClick={() => editor && addComment(editor)}
          />
        </div>

        <span className="editing-toolbar__separator" />

        <div className="editing-toolbar__group" aria-label="Block formatting">
          <ToolButton
            label="Quote"
            icon={<Quote size={19} />}
            active={state.blockquote}
            disabled={!editor}
            onClick={() => editor?.chain().focus().toggleWrap("blockquote").run()}
          />
          <ToolButton
            label={"Text alignment: " + alignment}
            icon={
              alignment === "center" ? <AlignCenter size={19} /> :
              alignment === "right" ? <AlignRight size={19} /> :
              alignment === "justify" ? <AlignJustify size={19} /> :
              <AlignLeft size={19} />
            }
            active={alignment !== "left"}
            disabled={!editor}
            onClick={() => editor && cycleTextAlignment(editor)}
          />
          <ToolButton
            label="Bulleted list"
            icon={<List size={19} />}
            active={state.bulletList}
            disabled={!editor}
            onClick={() => editor && toggleList(editor, "bulletList")}
          />
          <ToolButton
            label="Numbered list"
            icon={<ListOrdered size={19} />}
            active={state.orderedList}
            disabled={!editor}
            onClick={() => editor && toggleList(editor, "orderedList")}
          />
          <ToolButton
            label="Outdent list item"
            icon={<ListMinus size={19} />}
            disabled={!editor || !hasList}
            onClick={() => editor && changeIndent(editor, "decrease")}
          />
          <ToolButton
            label="Indent list item"
            icon={<ListPlus size={19} />}
            disabled={!editor || !hasList}
            onClick={() => editor && changeIndent(editor, "increase")}
          />
          <ToolButton
            label="Checklist"
            icon={<ListChecks size={19} />}
            active={state.taskList}
            disabled={!editor}
            onClick={() => editor && toggleList(editor, "taskList")}
          />
        </div>

        <span className="editing-toolbar__separator" />

        <div className="editing-toolbar__group" aria-label="Insert">
          <ToolButton
            label="Link"
            icon={<Link size={18} />}
            active={state.link}
            disabled={!editor}
            onClick={() => editor && applyLink(editor)}
          />
          <ToolButton
            label="Inline code"
            icon={<Braces size={19} />}
            active={state.code}
            disabled={!editor}
            onClick={() => editor?.chain().focus().toggleMark("code").run()}
          />
          <ToolButton
            label="Math expression"
            icon={<Sigma size={19} />}
            disabled={!editor}
            onClick={() => editor && insertMath(editor)}
          />
          <ToolButton
            label="Clear formatting"
            icon={<Eraser size={19} />}
            disabled={!editor}
            onClick={() => editor && clearFormatting(editor)}
          />
        </div>
      </div>

      <div className="editing-toolbar__more">
        <ToolButton
          label="More editing actions"
          icon={<MoreVertical size={18} />}
          active={moreOpen}
          disabled={!editor}
          onClick={() => setMoreOpen((open) => !open)}
        />
        {moreOpen && editor && (
          <div
            className="editing-toolbar__menu"
            role="menu"
            onKeyDown={(event) => {
              if (event.key === "Escape") setMoreOpen(false);
            }}
          >
            <button
              type="button"
              role="menuitem"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                editor.chain().focus().setHorizontalRule().run();
                setMoreOpen(false);
              }}
            >
              Insert horizontal divider
            </button>
            <button
              type="button"
              role="menuitem"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                editor.chain().focus().selectAll().run();
                setMoreOpen(false);
              }}
            >
              Select all note content
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

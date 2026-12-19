import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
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
  X,
} from "lucide-react";
import { liftListItem, sinkListItem, wrapInList } from "@tiptap/pm/schema-list";
import { MathPreview } from "./MathExpression";

type ListName = "bulletList" | "orderedList" | "taskList";
const LIST_NAMES: ListName[] = ["bulletList", "orderedList", "taskList"];

interface EditingToolbarProps {
  editor: Editor | null;
}

interface ToolButtonProps {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  shortcut?: string;
}

interface CommentRange {
  from: number;
  to: number;
}

interface CommentThread {
  key: string;
  commentId: string | null;
  text: string;
  excerpt: string;
  ranges: CommentRange[];
}

interface MathTarget {
  from: number;
  to: number;
  isExistingNode: boolean;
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

function readCommentThreads(editor: Editor): CommentThread[] {
  const threads = new Map<string, CommentThread>();

  // The editor can be in the middle of teardown while React effects are
  // cleaning up. Never inspect a destroyed editor or an unavailable document.
  if (!editor || editor.isDestroyed) return [];

  const doc = editor.state?.doc;
  const commentMark = editor.schema?.marks?.comment;
  if (!doc || typeof doc.descendants !== "function" || !commentMark) return [];

  try {
    doc.descendants((node, position) => {
      // ProseMirror normally supplies a Node here, but guard the runtime
      // boundary as persisted documents and editor teardown can be transient.
      if (node == null || typeof node !== "object") return;

      const marks = node.marks;
      if (!node.isText || typeof node.text !== "string" || node.text.length === 0) return;
      if (!Array.isArray(marks) || marks.length === 0) return;

      for (const mark of marks) {
        if (!mark || mark.type !== commentMark || !mark.attrs) continue;
        const text = String(mark.attrs.comment ?? "").trim();
        if (!text) continue;

        const commentId =
          typeof mark.attrs.commentId === "string" && mark.attrs.commentId.length > 0
            ? mark.attrs.commentId
            : null;
        const key = commentId ? "id:" + commentId : "legacy:" + text;
        let thread = threads.get(key);

        if (!thread) {
          thread = {
            key,
            commentId,
            text,
            excerpt: "",
            ranges: [],
          };
          threads.set(key, thread);
        }

        thread.excerpt += node.text;
        thread.ranges.push({ from: position, to: position + node.nodeSize });
      }
    });
  } catch (error) {
    // A malformed/transient document must not take down the whole toolbar.
    console.error("[EditingToolbar] Failed to read comment threads:", error);
    return [];
  }

  return Array.from(threads.values());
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

  if (activeList && activeList !== "taskList" && listName !== "taskList") {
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
            dispatch(state.tr.setNodeMarkup($from.before(depth), targetType, node.attrs));
          }
          return true;
        }
        return false;
      })
      .run();
    return;
  }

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

function clearFormatting(editor: Editor) {
  editor.chain().focus().unsetAllMarks().clearNodes().run();
}

export function EditingToolbar({ editor }: EditingToolbarProps) {
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentSelection, setCommentSelection] = useState<CommentRange | null>(null);
  const [commentDraft, setCommentDraft] = useState("");
  const [editingCommentKey, setEditingCommentKey] = useState<string | null>(null);
  const [selectedCommentKey, setSelectedCommentKey] = useState<string | null>(null);
  const [commentThreads, setCommentThreads] = useState<CommentThread[]>([]);
  const [mathOpen, setMathOpen] = useState(false);
  const [mathDraft, setMathDraft] = useState("");
  const [mathTarget, setMathTarget] = useState<MathTarget | null>(null);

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

  useEffect(() => {
    if (!editor) {
      setCommentThreads([]);
      return;
    }

    const refresh = () => {
      if (!editor.isDestroyed) {
        setCommentThreads(readCommentThreads(editor));
      }
    };
    let annotationDom: HTMLElement | null = null;

    const onAnnotationClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const annotation = target?.closest<HTMLElement>(".note-comment");
      if (!annotation) return;

      const commentId = annotation.dataset.commentId;
      const legacyText = annotation.dataset.comment ?? "";
      setSelectedCommentKey(
        commentId ? "id:" + commentId : legacyText ? "legacy:" + legacyText : null,
      );
      setCommentSelection(null);
      setEditingCommentKey(null);
      setCommentDraft("");
      setCommentOpen(true);
    };

    const attachAnnotationListener = () => {
      // In Tiptap 3, accessing editor.view before the EditorView is created
      // throws. The create event fires once the view becomes available.
      if (editor.isDestroyed || !editor.isInitialized || annotationDom) return;

      try {
        annotationDom = editor.view.dom;
        annotationDom.addEventListener("click", onAnnotationClick);
      } catch {
        // The editor may still be mounting; the create event will retry.
        annotationDom = null;
      }
    };

    refresh();
    editor.on("transaction", refresh);
    editor.on("create", attachAnnotationListener);
    attachAnnotationListener();

    return () => {
      editor.off("transaction", refresh);
      editor.off("create", attachAnnotationListener);
      annotationDom?.removeEventListener("click", onAnnotationClick);
      annotationDom = null;
    };
  }, [editor]);

  const hasList = state.activeList !== null;
  const alignment = state.alignment;

  const openCommentPanel = () => {
    if (!editor) return;
    const selection = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(selection.from, selection.to, " ").trim();

    setCommentSelection(
      !selection.empty && selectedText.length > 0
        ? { from: selection.from, to: selection.to }
        : null,
    );
    setCommentDraft("");
    setEditingCommentKey(null);
    setSelectedCommentKey(null);
    setCommentOpen((open) => !open);
  };

  const saveNewComment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editor || !commentSelection || !commentDraft.trim()) return;
    const markType = editor.schema.marks.comment;
    if (!markType) return;

    const commentId = crypto.randomUUID();
    const mark = markType.create({
      commentId,
      comment: commentDraft.trim(),
    });
    editor.view.dispatch(
      editor.state.tr.addMark(commentSelection.from, commentSelection.to, mark),
    );
    editor.view.focus();
    setSelectedCommentKey("id:" + commentId);
    setCommentDraft("");
    setCommentSelection(null);
  };

  const saveEditedComment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editor || !editingCommentKey || !commentDraft.trim()) return;
    const thread = commentThreads.find((item) => item.key === editingCommentKey);
    const markType = editor.schema.marks.comment;
    if (!thread || !markType) return;

    const commentId = thread.commentId ?? crypto.randomUUID();
    let transaction = editor.state.tr;
    const mark = markType.create({ commentId, comment: commentDraft.trim() });

    for (const range of thread.ranges) {
      transaction = transaction.removeMark(range.from, range.to, markType);
      transaction = transaction.addMark(range.from, range.to, mark);
    }

    editor.view.dispatch(transaction);
    editor.view.focus();
    setEditingCommentKey(null);
    setSelectedCommentKey("id:" + commentId);
    setCommentDraft("");
  };

  const removeComment = (thread: CommentThread) => {
    if (!editor) return;
    const markType = editor.schema.marks.comment;
    if (!markType) return;

    let transaction = editor.state.tr;
    for (const range of thread.ranges) {
      transaction = transaction.removeMark(range.from, range.to, markType);
    }
    editor.view.dispatch(transaction);
    setEditingCommentKey(null);
    setSelectedCommentKey((current) => current === thread.key ? null : current);
    setCommentDraft("");
  };

  const startEditingComment = (thread: CommentThread) => {
    setEditingCommentKey(thread.key);
    setCommentDraft(thread.text);
  };

  const openMathEditor = () => {
    if (!editor) return;
    const selection = editor.state.selection;
    const isExistingNode =
      selection instanceof NodeSelection &&
      selection.node.type.name === "mathExpression";
    if (selection instanceof NodeSelection && !isExistingNode) {
      window.alert("Place the cursor inside a text block to insert an inline equation.");
      return;
    }

    setMathTarget({
      from: selection.from,
      to: selection.to,
      isExistingNode,
    });
    setMathDraft(
      isExistingNode ? String(selection.node.attrs.latex ?? "") : "",
    );
    setMathOpen(true);
  };

  const saveMathExpression = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editor || !mathTarget || !mathDraft.trim()) return;
    const nodeType = editor.schema.nodes.mathExpression;
    if (!nodeType) return;

    const latex = mathDraft.trim();
    let transaction = editor.state.tr;

    if (mathTarget.isExistingNode) {
      const currentNode = editor.state.doc.nodeAt(mathTarget.from);
      if (!currentNode || currentNode.type !== nodeType) return;
      transaction = transaction.setNodeMarkup(mathTarget.from, nodeType, {
        ...currentNode.attrs,
        latex,
      });
    } else {
      transaction = transaction.replaceRangeWith(
        mathTarget.from,
        mathTarget.to,
        nodeType.create({ latex }),
      );
    }

    editor.view.dispatch(transaction.scrollIntoView());
    editor.view.focus();
    setMathOpen(false);
    setMathTarget(null);
  };

  const closeMathEditor = () => {
    setMathOpen(false);
    setMathTarget(null);
  };

  return (
    <div className="editing-toolbar" role="toolbar" aria-label="Note editing toolbar">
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
          <div className="editing-toolbar__comment-control">
            <ToolButton
              label="Comments"
              icon={<MessageSquare size={18} />}
              active={state.comment || commentOpen}
              disabled={!editor}
              onClick={openCommentPanel}
            />
            {commentOpen && editor && (
              <section
                className="editing-toolbar__comments"
                role="dialog"
                aria-label="Comments"
                onKeyDown={(event) => {
                  if (event.key === "Escape") setCommentOpen(false);
                }}
              >
                <div className="editing-toolbar__comments-header">
                  <strong>Comments</strong>
                  <span>{commentThreads.length}</span>
                  <button
                    type="button"
                    className="editing-toolbar__comments-close"
                    aria-label="Close comments"
                    onClick={() => setCommentOpen(false)}
                  >
                    <X size={15} />
                  </button>
                </div>

                {editingCommentKey ? (
                  <form className="editing-toolbar__comment-form" onSubmit={saveEditedComment}>
                    <label htmlFor="edit-comment-text">Edit comment</label>
                    <textarea
                      id="edit-comment-text"
                      autoFocus
                      rows={3}
                      value={commentDraft}
                      onChange={(event) => setCommentDraft(event.target.value)}
                    />
                    <div className="editing-toolbar__comment-actions">
                      <button type="button" onClick={() => {
                        setEditingCommentKey(null);
                        setCommentDraft("");
                      }}>
                        Cancel
                      </button>
                      <button type="submit" disabled={!commentDraft.trim()}>
                        Save changes
                      </button>
                    </div>
                  </form>
                ) : commentSelection ? (
                  <form className="editing-toolbar__comment-form" onSubmit={saveNewComment}>
                    <label htmlFor="new-comment-text">Add a comment to selected text</label>
                    <textarea
                      id="new-comment-text"
                      autoFocus
                      rows={3}
                      value={commentDraft}
                      placeholder="Write a comment…"
                      onChange={(event) => setCommentDraft(event.target.value)}
                    />
                    <div className="editing-toolbar__comment-actions">
                      <button type="button" onClick={() => {
                        setCommentSelection(null);
                        setCommentDraft("");
                      }}>
                        Cancel
                      </button>
                      <button type="submit" disabled={!commentDraft.trim()}>
                        Add comment
                      </button>
                    </div>
                  </form>
                ) : (
                  <p className="editing-toolbar__comments-hint">
                    Select text in the note to attach a new comment.
                  </p>
                )}

                <div className="editing-toolbar__comment-list">
                  {commentThreads.length === 0 ? (
                    <p className="editing-toolbar__comments-empty">No comments yet.</p>
                  ) : commentThreads.map((thread) => (
                    <article
                      className={
                        thread.key === selectedCommentKey
                          ? "editing-toolbar__comment is-selected"
                          : "editing-toolbar__comment"
                      }
                      key={thread.key}
                    >
                      <p className="editing-toolbar__comment-quote">
                        “{thread.excerpt || "Selected text"}”
                      </p>
                      <p className="editing-toolbar__comment-text">{thread.text}</p>
                      <div className="editing-toolbar__comment-actions">
                        <button type="button" onClick={() => {
                          setSelectedCommentKey(thread.key);
                          startEditingComment(thread);
                        }}>
                          Edit
                        </button>
                        <button type="button" onClick={() => removeComment(thread)}>
                          Delete
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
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
            label={"Text alignment: " + state.alignment}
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
            onClick={openMathEditor}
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
        <button
          type="button"
          className="editing-toolbar__button editing-toolbar__button--placeholder"
          aria-label="More editing actions"
          title="More editing actions (not configured yet)"
          disabled
        >
          <MoreVertical size={18} />
        </button>
      </div>

      {mathOpen && (
        <div className="math-dialog-backdrop">
          <section
            className="math-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="math-dialog-title"
          >
            <header className="math-dialog__header">
              <h2 id="math-dialog-title">
                {mathTarget?.isExistingNode ? "Edit equation" : "Insert equation"}
              </h2>
              <button
                type="button"
                className="editing-toolbar__button"
                aria-label="Close equation editor"
                onClick={closeMathEditor}
              >
                <X size={17} />
              </button>
            </header>
            <form onSubmit={saveMathExpression}>
              <label htmlFor="math-latex-input">LaTeX expression</label>
              <input
                id="math-latex-input"
                autoFocus
                maxLength={1000}
                value={mathDraft}
                onChange={(event) => setMathDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") closeMathEditor();
                }}
                placeholder="e.g. \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}"
                spellCheck={false}
              />
              <div className="math-dialog__preview">
                <span className="math-dialog__preview-label">Preview</span>
                {mathDraft.trim() ? (
                  <MathPreview latex={mathDraft} />
                ) : (
                  <span className="math-dialog__preview-empty">Your equation will appear here.</span>
                )}
              </div>
              <p className="math-dialog__help">
                Supports fractions, roots, powers, subscripts, Greek letters and common operators.
              </p>
              <footer className="math-dialog__actions">
                <button type="button" onClick={closeMathEditor}>Cancel</button>
                <button type="submit" disabled={!mathDraft.trim()}>
                  {mathTarget?.isExistingNode ? "Update equation" : "Insert equation"}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

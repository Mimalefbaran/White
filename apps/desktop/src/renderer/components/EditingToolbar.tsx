import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Editor, JSONContent } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { NodeSelection, TextSelection, type Transaction } from "@tiptap/pm/state";
import { type MarkType, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { type EditorView } from "@tiptap/pm/view";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  Braces,
  Eraser,
  Highlighter,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  LetterH,
  Italic,
  Link,
  List,
  ListChecks,
  ListMinus,
  ListOrdered,
  ListPlus,
  MessageSquare,
  Quote,
  Redo2,
  Sigma,
  Strikethrough,
  TextInitial,
  Table2,
  Underline as UnderlineIcon,
  Undo2,
  X,
} from "lucide-react";
import { liftListItem, sinkListItem, wrapInList } from "@tiptap/pm/schema-list";
import { MathPreview } from "./MathExpression";
import {
  getMultiCursorSelectionRanges,
  isMultiCursorSelectionTransaction,
} from "./MultiCursor";
import { HighlightColorPicker } from "./HighlightColorPicker";
import {
  formatReplyTime,
  initialsFor,
  readCommentThreads,
  type CommentRange,
  type CommentReply,
  type CommentThread,
} from "./comment-threads";

type ListName = "bulletList" | "orderedList" | "taskList";
type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;
const LIST_NAMES: ListName[] = ["bulletList", "orderedList", "taskList"];
const HEADING_LEVELS: HeadingLevel[] = [1, 2, 3, 4, 5, 6];
const HEADING_LEVEL_STORAGE_KEY = "white:editing-toolbar:last-heading-level:v1";
const HEADING_ICONS = [Heading1, Heading2, Heading3, Heading4, Heading5, Heading6] as const;
const TOOLBAR_CONTROL_SELECTOR =
  ".editing-toolbar__tools .editing-toolbar__button:not(:disabled), .editing-toolbar__tools .editing-toolbar__highlight-dropdown:not(:disabled)";

function readLastHeadingLevel(): HeadingLevel | null {
  if (typeof window === "undefined") return null;

  try {
    const saved = Number(window.localStorage.getItem(HEADING_LEVEL_STORAGE_KEY));
    return HEADING_LEVELS.includes(saved as HeadingLevel)
      ? saved as HeadingLevel
      : null;
  } catch {
    return null;
  }
}

function HeadingToolbarIcon({ level }: { level: HeadingLevel | null }) {
  const Icon = level === null ? LetterH : HEADING_ICONS[level - 1] ?? LetterH;
  return <Icon size={19} />;
}

interface EditingToolbarProps {
  editor: Editor | null;
  canRestoreImage?: boolean;
  onRestoreImage?: () => void;
  canUndoImageMove?: boolean;
  onUndoImageMove?: () => void;
  onCommentsVisibilityChange: (visible: boolean) => void;
}

interface ToolButtonProps {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  shortcut?: string;
  hasPopup?: "menu";
  expanded?: boolean;
  onContextMenu?: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}

interface MathTarget {
  from: number;
  to: number;
  isExistingNode: boolean;
}

function createTableContent(rows = 3, columns = 3): JSONContent {
  return {
    type: "table",
    content: Array.from({ length: rows }, (_, rowIndex) => ({
      type: "tableRow",
      content: Array.from({ length: columns }, () => ({
        type: rowIndex === 0 ? "tableHeader" : "tableCell",
        content: [{ type: "paragraph" }],
      })),
    })),
  };
}

const EMPTY_TOOLBAR_STATE = {
  headingLevel: null as number | null,
  dropCap: false,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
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
  active,
  disabled = false,
  shortcut,
  hasPopup,
  expanded,
  onContextMenu,
}: ToolButtonProps) {
  return (
    <button
      type="button"
      className={active ? "editing-toolbar__button is-active" : "editing-toolbar__button"}
      aria-label={label}
      tabIndex={-1}
      {...(active !== undefined ? { "aria-pressed": active } : {})}
      {...(hasPopup ? { "aria-haspopup": hasPopup, "aria-expanded": Boolean(expanded) } : {})}
      title={shortcut ? label + " (" + shortcut + ")" : label}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      {icon}
    </button>
  );
}

function getReadyEditorView(editor: Editor | null) {
  if (!editor || editor.isDestroyed || !editor.isInitialized) return null;
  try {
    return editor.view;
  } catch {
    // Tiptap 3 throws while its EditorView is being created or torn down.
    return null;
  }
}

function activeListName(editor: Editor): ListName | null {
  const view = getReadyEditorView(editor);
  if (!view) return null;

  const { $from } = view.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name;
    if ((LIST_NAMES as string[]).includes(name)) return name as ListName;
  }
  return null;
}

export function toggleList(editor: Editor, listName: ListName) {
  const view = getReadyEditorView(editor);
  if (!view) return;

  const activeList = activeListName(editor);

  if (activeList === listName) {
    const itemName = listName === "taskList" ? "taskItem" : "listItem";
    const itemType = view.state.schema.nodes[itemName];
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
    const currentItemType = view.state.schema.nodes[currentItemName];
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
  const view = getReadyEditorView(editor);
  if (!view) return;

  const itemName = activeListName(editor) === "taskList" ? "taskItem" : "listItem";
  const itemType = view.state.schema.nodes[itemName];
  if (!itemType) return;

  const command = direction === "increase" ? sinkListItem(itemType) : liftListItem(itemType);
  editor.chain().focus().command(({ state, dispatch }) => command(state, dispatch)).run();
}

interface DropCapRange {
  from: number;
  to: number;
  active: boolean;
}

function firstLetterInCurrentParagraph(editor: Editor): DropCapRange | null {
  const view = getReadyEditorView(editor);
  if (!view) return null;

  const { $from } = view.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const paragraph = $from.node(depth);
    if (paragraph.type.name !== "paragraph") continue;

    const paragraphStart = $from.before(depth);
    let result: DropCapRange | null = null;
    paragraph.descendants((node, offset) => {
      if (result || !node.isText || !node.text) return;

      const firstText = /\S/u.exec(node.text);
      if (!firstText) return;

      const character = Array.from(node.text.slice(firstText.index))[0];
      if (!character) return;
      const from = paragraphStart + 1 + offset + firstText.index;
      result = {
        from,
        to: from + character.length,
        active: node.marks.some((mark) => mark.type.name === "dropCap"),
      };
    });
    return result;
  }

  return null;
}

function toggleDropCap(editor: Editor) {
  const view = getReadyEditorView(editor);
  if (!view) return;

  const range = firstLetterInCurrentParagraph(editor);
  const markType = view.state.schema.marks.dropCap;
  if (!range || !markType) return;

  const transaction = range.active
    ? view.state.tr.removeMark(range.from, range.to, markType)
    : view.state.tr.addMark(range.from, range.to, markType.create());

  view.dispatch(transaction.scrollIntoView());
  view.focus();
}

function applyHeadingLevel(editor: Editor, level: HeadingLevel) {
  if (!getReadyEditorView(editor)) return;
  editor.chain().focus().setNode("heading", { level }).run();
}

function cycleTextAlignment(editor: Editor) {
  if (!editor || !getReadyEditorView(editor)) return;
  const nodeName = editor.isActive("heading") ? "heading" : "paragraph";
  const current = editor.getAttributes(nodeName).textAlign as string | undefined;
  const alignments = ["left", "center", "right", "justify"];
  const index = alignments.indexOf(current ?? "left");
  const next = alignments[(index + 1) % alignments.length] ?? "left";
  editor.chain().focus().updateAttributes(nodeName, { textAlign: next }).run();
}

function applyLink(editor: Editor) {
  const view = getReadyEditorView(editor);
  if (!view) return;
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

  if (view.state.selection.empty) {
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

function rangeHasMarkEverywhere(
  doc: ProseMirrorNode,
  from: number,
  to: number,
  markType: MarkType,
): boolean {
  let foundText = false;
  let everyTextNodeMarked = true;

  doc.nodesBetween(from, to, (node, position) => {
    if (!node.isText || !node.text) return;
    const overlapFrom = Math.max(from, position);
    const overlapTo = Math.min(to, position + node.nodeSize);
    if (overlapFrom >= overlapTo) return;

    foundText = true;
    if (!node.marks.some((mark) => mark.type === markType)) {
      everyTextNodeMarked = false;
    }
  });

  return foundText && everyTextNodeMarked;
}

function applyHighlightToAllSelections(
  view: EditorView,
  color: string,
  remove = false,
): boolean {
  const ranges = getMultiCursorSelectionRanges(view.state);
  const markType = view.state.schema.marks.highlight;
  if (ranges.length === 0 || !markType) return false;

  let transaction = view.state.tr;
  for (const range of ranges) {
    transaction = remove
      ? transaction.removeMark(range.from, range.to, markType)
      : transaction.addMark(range.from, range.to, markType.create({ color }));
  }

  if (transaction.docChanged) view.dispatch(transaction.scrollIntoView());
  return true;
}

function clearFormatting(editor: Editor) {
  if (!editor || !getReadyEditorView(editor)) return;
  editor
    .chain()
    .focus()
    .command(({ state, tr }) => {
      const commentMark = state.schema.marks.comment;
      const { from, to, empty, $from } = state.selection;

      if (empty) {
        const activeMarks = state.storedMarks ?? $from.marks();
        tr.setStoredMarks(activeMarks.filter((mark) => mark.type === commentMark));
      } else {
        for (const markType of Object.values(state.schema.marks)) {
          if (markType === commentMark) continue;
          tr.removeMark(from, to, markType);
        }
      }
      return true;
    })
    .clearNodes()
    .run();
}

export function EditingToolbar({
  editor,
  canRestoreImage = false,
  onRestoreImage,
  canUndoImageMove = false,
  onUndoImageMove,
  onCommentsVisibilityChange,
}: EditingToolbarProps) {
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentSelection, setCommentSelection] = useState<CommentRange | null>(null);
  const commentSelectionRef = useRef<CommentRange | null>(null);
  const setActiveCommentSelection = (range: CommentRange | null) => {
    commentSelectionRef.current = range;
    setCommentSelection(range);
  };
  const [commentDraft, setCommentDraft] = useState("");
  const [editingCommentKey, setEditingCommentKey] = useState<string | null>(null);
  const [selectedCommentKey, setSelectedCommentKey] = useState<string | null>(null);
  const [commentThreads, setCommentThreads] = useState<CommentThread[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [animatedReplyId, setAnimatedReplyId] = useState<string | null>(null);
  const [commentOffsets, setCommentOffsets] = useState<Record<string, number>>({});
  const [commentRailHeight, setCommentRailHeight] = useState(0);
  const commentRailRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const commentCardRefs = useRef(new Map<string, HTMLElement>());
  const [headingMenuOpen, setHeadingMenuOpen] = useState(false);
  const headingControlRef = useRef<HTMLDivElement | null>(null);
  const [lastHeadingLevel, setLastHeadingLevel] = useState<HeadingLevel | null>(readLastHeadingLevel);
  const rememberHeadingLevel = (level: HeadingLevel) => {
    setLastHeadingLevel(level);
    try {
      window.localStorage.setItem(HEADING_LEVEL_STORAGE_KEY, String(level));
    } catch {
      // The toolbar still remembers the level for this session if storage is unavailable.
    }
  };
  const [highlightPickerOpen, setHighlightPickerOpen] = useState(false);
  const [highlightModeEnabled, setHighlightModeEnabled] = useState(false);
  const [highlightColor, setHighlightColor] = useState("rgba(204, 169, 79, 0.38)");
  const highlightControlRef = useRef<HTMLDivElement | null>(null);
  const [mathOpen, setMathOpen] = useState(false);
  const [mathDraft, setMathDraft] = useState("");
  const [mathTarget, setMathTarget] = useState<MathTarget | null>(null);

  const state = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => ({
      headingLevel: currentEditor?.isActive("heading")
        ? Number(currentEditor.getAttributes("heading").level ?? 1)
        : null,
      dropCap: currentEditor
        ? Boolean(firstLetterInCurrentParagraph(currentEditor)?.active)
        : false,
      bold: Boolean(currentEditor?.isActive("bold")),
      italic: Boolean(currentEditor?.isActive("italic")),
      underline: Boolean(currentEditor?.isActive("underline")),
      strike: Boolean(currentEditor?.isActive("strike")),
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

  const commentsVisible = commentOpen || commentThreads.length > 0;

  useEffect(() => {
    onCommentsVisibilityChange(commentsVisible);
  }, [commentsVisible, onCommentsVisibilityChange]);

  useEffect(() => {
    if (!editor) {
      setCommentThreads([]);
      setActiveCommentSelection(null);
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
      setActiveCommentSelection(null);
      setEditingCommentKey(null);
      setCommentDraft("");
    };

    const attachAnnotationListener = () => {
      // In Tiptap 3, accessing editor.view before the EditorView is created
      // throws. The create event fires once the view becomes available.
      if (annotationDom) return;
      const view = getReadyEditorView(editor);
      if (!view) return;

      try {
        annotationDom = view.dom;
        annotationDom.addEventListener("click", onAnnotationClick);
      } catch {
        // The editor may still be mounting; the create event will retry.
        annotationDom = null;
      }
    };

    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      // Selection-only transactions are frequent (cursor movement, toolbar
      // focus, etc.) and cannot change comment marks or their stored ranges.
      // Avoid traversing the entire document unless its content actually changed.
      if (!transaction.docChanged) return;
      refresh();

      const current = commentSelectionRef.current;
      if (!current) return;

      // Keep the original text anchored while the document changes. Text
      // inserted at either edge stays outside the comment; edits inside the
      // selected range remain part of the range.
      const mappedFrom = transaction.mapping.mapResult(current.from, 1);
      const mappedTo = transaction.mapping.mapResult(current.to, -1);
      const next = mappedTo.pos > mappedFrom.pos
        ? { from: mappedFrom.pos, to: mappedTo.pos }
        : null;

      commentSelectionRef.current = next;
      setCommentSelection(next);
    };

    refresh();
    editor.on("transaction", onTransaction);
    editor.on("create", attachAnnotationListener);
    attachAnnotationListener();

    return () => {
      editor.off("transaction", onTransaction);
      editor.off("create", attachAnnotationListener);
      annotationDom?.removeEventListener("click", onAnnotationClick);
      annotationDom = null;
    };
  }, [editor]);

  const editorReady = getReadyEditorView(editor) !== null;
  const hasList = state.activeList !== null;
  const alignment = state.alignment;

  useEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const controls = Array.from(
      toolbar.querySelectorAll<HTMLButtonElement>(TOOLBAR_CONTROL_SELECTOR),
    );
    const active = controls.find((control) => control === document.activeElement);
    const current = active ?? controls.find((control) => control.tabIndex === 0) ?? controls[0];
    if (!current) return;
    controls.forEach((control) => {
      control.tabIndex = control === current ? 0 : -1;
    });
  }, [editorReady, state]);

  const handleToolbarFocusCapture = (event: ReactFocusEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement) || !target.matches(TOOLBAR_CONTROL_SELECTOR)) return;
    const controls = Array.from(
      toolbarRef.current?.querySelectorAll<HTMLButtonElement>(TOOLBAR_CONTROL_SELECTOR) ?? [],
    );
    controls.forEach((control) => {
      control.tabIndex = control === target ? 0 : -1;
    });
  };

  const handleToolbarKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const target = event.target;
    if (!(target instanceof HTMLButtonElement) || !target.matches(TOOLBAR_CONTROL_SELECTOR)) return;

    const controls = Array.from(
      toolbarRef.current?.querySelectorAll<HTMLButtonElement>(TOOLBAR_CONTROL_SELECTOR) ?? [],
    );
    const currentIndex = controls.indexOf(target);
    if (currentIndex < 0 || controls.length === 0) return;

    const nextIndex = event.key === "Home"
      ? 0
      : event.key === "End"
        ? controls.length - 1
        : (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + controls.length) % controls.length;
    const next = controls[nextIndex];
    if (!next) return;

    controls.forEach((control) => {
      control.tabIndex = control === next ? 0 : -1;
    });
    next.focus();
    event.preventDefault();
  };

  useEffect(() => {
    if (!highlightPickerOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !highlightControlRef.current?.contains(target)) {
        setHighlightPickerOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHighlightPickerOpen(false);
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [highlightPickerOpen]);

  useEffect(() => {
    if (!editor || !highlightModeEnabled) return;

    let pendingTimer: ReturnType<typeof window.setTimeout> | null = null;
    const applyCurrentSelection = () => {
      if (pendingTimer !== null) window.clearTimeout(pendingTimer);
      pendingTimer = window.setTimeout(() => {
        pendingTimer = null;
        const view = getReadyEditorView(editor);
        if (!view) return;
        const { state: editorState } = view;
        const ranges = getMultiCursorSelectionRanges(editorState);
        const markType = editorState.schema.marks.highlight;
        if (ranges.length === 0 || !markType) return;

        let transaction = editorState.tr;
        for (const range of ranges) {
          transaction = transaction.addMark(
            range.from,
            range.to,
            markType.create({ color: highlightColor }),
          );
        }
        if (transaction.docChanged) view.dispatch(transaction);
      }, 70);
    };
    const onSelectionTransaction = ({ transaction }: { transaction: Transaction }) => {
      // Secondary multi-cursor ranges can change without changing the primary
      // ProseMirror selection, so listen for both kinds of selection updates.
      if (!transaction.selectionSet && !isMultiCursorSelectionTransaction(transaction)) return;
      applyCurrentSelection();
    };
    const stopHighlightMode = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHighlightModeEnabled(false);
    };

    editor.on("transaction", onSelectionTransaction);
    document.addEventListener("keydown", stopHighlightMode);
    return () => {
      editor.off("transaction", onSelectionTransaction);
      document.removeEventListener("keydown", stopHighlightMode);
      if (pendingTimer !== null) window.clearTimeout(pendingTimer);
    };
  }, [editor, highlightModeEnabled, highlightColor]);

  useEffect(() => {
    if (!headingMenuOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !headingControlRef.current?.contains(target)) {
        setHeadingMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHeadingMenuOpen(false);
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [headingMenuOpen]);

  const applyHighlightColor = (color: string) => {
    setHighlightColor(color);
    const view = getReadyEditorView(editor);
    if (!view) return;
    applyHighlightToAllSelections(view, color);
  };

  const toggleHighlight = () => {
    const view = getReadyEditorView(editor);
    if (!view) return;

    if (highlightModeEnabled) {
      setHighlightModeEnabled(false);
      view.focus();
      return;
    }

    const { state: editorState } = view;
    const ranges = getMultiCursorSelectionRanges(editorState);
    const markType = editorState.schema.marks.highlight;
    const allRangesHighlighted = markType !== undefined &&
      ranges.length > 0 &&
      ranges.every((range) =>
        rangeHasMarkEverywhere(editorState.doc, range.from, range.to, markType),
      );

    if (allRangesHighlighted) {
      applyHighlightToAllSelections(view, highlightColor, true);
      return;
    }

    setHighlightModeEnabled(true);
    if (ranges.length > 0) applyHighlightToAllSelections(view, highlightColor);
    view.focus();
  };

  const toggleHighlightPicker = () => {
    if (!editor || !getReadyEditorView(editor)) return;
    const existing = editor.getAttributes("highlight").color;
    if (typeof existing === "string" && existing.trim()) setHighlightColor(existing);
    setHighlightPickerOpen((open) => !open);
  };

  const openCommentPanel = () => {
    const view = getReadyEditorView(editor);
    if (!view) return;
    const { selection, doc } = view.state;
    const selectedText = doc.textBetween(selection.from, selection.to, " ").trim();

    setActiveCommentSelection(
      !selection.empty && selectedText.length > 0
        ? { from: selection.from, to: selection.to }
        : null,
    );
    setCommentDraft("");
    setEditingCommentKey(null);
    setSelectedCommentKey(null);
    setCommentOpen(true);
  };

  const saveNewComment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const view = getReadyEditorView(editor);
    const activeRange = commentSelectionRef.current;
    if (!view || !activeRange || !commentDraft.trim()) return;
    const { state } = view;
    if (
      !Number.isInteger(activeRange.from) ||
      !Number.isInteger(activeRange.to) ||
      activeRange.from < 0 ||
      activeRange.to <= activeRange.from ||
      activeRange.to > state.doc.content.size
    ) return;
    const markType = state.schema.marks.comment;
    if (!markType) return;

    const commentId = crypto.randomUUID();
    const mark = markType.create({
      commentId,
      comment: commentDraft.trim(),
      author: "You",
      createdAt: new Date().toISOString(),
      replies: [],
      resolved: false,
    });
    const transaction = state.tr.addMark(activeRange.from, activeRange.to, mark);
    const caret = TextSelection.create(transaction.doc, activeRange.from);
    transaction.setSelection(caret);
    transaction.setStoredMarks(caret.$from.marks().filter((activeMark) => activeMark.type !== markType));
    view.dispatch(transaction.scrollIntoView());
    view.focus();
    setSelectedCommentKey("id:" + commentId);
    setCommentDraft("");
    setActiveCommentSelection(null);
    setCommentOpen(false);
  };

  const saveEditedComment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const view = getReadyEditorView(editor);
    if (!view || !editingCommentKey || !commentDraft.trim()) return;
    const thread = commentThreads.find((item) => item.key === editingCommentKey);
    const { state } = view;
    const markType = state.schema.marks.comment;
    if (!thread || !markType) return;
    const validRanges = thread.ranges.filter((range) =>
      Number.isInteger(range.from) &&
      Number.isInteger(range.to) &&
      range.from >= 0 &&
      range.to > range.from &&
      range.to <= state.doc.content.size
    );
    if (validRanges.length === 0) return;

    const commentId = thread.commentId ?? crypto.randomUUID();
    let transaction = state.tr;
    const mark = markType.create({
      commentId,
      comment: commentDraft.trim(),
      author: thread.author,
      createdAt: thread.createdAt,
      replies: thread.replies,
      resolved: thread.resolved,
    });

    for (const range of validRanges) {
      transaction = transaction.removeMark(range.from, range.to, markType);
      transaction = transaction.addMark(range.from, range.to, mark);
    }

    view.dispatch(transaction);
    view.focus();
    setEditingCommentKey(null);
    setSelectedCommentKey("id:" + commentId);
    setCommentDraft("");
  };

  const removeComment = (thread: CommentThread) => {
    const view = getReadyEditorView(editor);
    if (!view) return;
    const { state } = view;
    const markType = state.schema.marks.comment;
    if (!markType) return;

    const validRanges = thread.ranges.filter((range) =>
      Number.isInteger(range.from) &&
      Number.isInteger(range.to) &&
      range.from >= 0 &&
      range.to > range.from &&
      range.to <= state.doc.content.size
    );
    if (validRanges.length === 0) return;

    let transaction = state.tr;
    for (const range of validRanges) {
      transaction = transaction.removeMark(range.from, range.to, markType);
    }
    view.dispatch(transaction);
    setEditingCommentKey(null);
    setSelectedCommentKey((current) => current === thread.key ? null : current);
    setCommentDraft("");
  };

  const startEditingComment = (thread: CommentThread) => {
    setEditingCommentKey(thread.key);
    setCommentDraft(thread.text);
  };

  const persistCommentThread = (
    thread: CommentThread,
    patch: Partial<Pick<CommentThread, "replies" | "resolved">>,
  ) => {
    const view = getReadyEditorView(editor);
    if (!view) return;
    const { state } = view;
    const markType = state.schema.marks.comment;
    if (!markType) return;

    const commentId = thread.commentId ?? crypto.randomUUID();
    const mark = markType.create({
      commentId,
      comment: thread.text,
      author: thread.author,
      createdAt: thread.createdAt,
      replies: patch.replies ?? thread.replies,
      resolved: patch.resolved ?? thread.resolved,
    });

    const validRanges = thread.ranges.filter((range) =>
      Number.isInteger(range.from) &&
      Number.isInteger(range.to) &&
      range.from >= 0 &&
      range.to > range.from &&
      range.to <= state.doc.content.size
    );
    if (validRanges.length === 0) return;

    let transaction = state.tr;
    for (const range of validRanges) {
      transaction = transaction.removeMark(range.from, range.to, markType);
      transaction = transaction.addMark(range.from, range.to, mark);
    }
    view.dispatch(transaction);
    setSelectedCommentKey("id:" + commentId);
  };

  const sendReply = (event: FormEvent<HTMLFormElement>, thread: CommentThread) => {
    event.preventDefault();
    const text = (replyDrafts[thread.key] ?? "").trim();
    if (!text || thread.resolved) return;

    const reply: CommentReply = {
      id: crypto.randomUUID(),
      author: "You",
      createdAt: new Date().toISOString(),
      text,
    };
    persistCommentThread(thread, { replies: [...thread.replies, reply] });
    setAnimatedReplyId(reply.id);
    setReplyDrafts((current) => ({ ...current, [thread.key]: "" }));
  };

  const toggleResolveComment = (thread: CommentThread) => {
    persistCommentThread(thread, { resolved: !thread.resolved });
  };

  // Measure each comment against its marked text and keep adjacent cards from
  // colliding. The host and editor scroll together, so viewport coordinates
  // produce stable offsets inside the note's side rail.
  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed) {
      setCommentOffsets({});
      setCommentRailHeight(0);
      return;
    }

    const host = document.getElementById("note-comments-sidebar");
    if (!host) return;

    const updatePositions = () => {
      if (editor.isDestroyed || !editor.isInitialized) return;

      const view = getReadyEditorView(editor);
      if (!view) return;

      const hostRect = host.getBoundingClientRect();
      const anchors = commentThreads.map((thread) => {
        let top = 0;
        try {
          const firstRange = thread.ranges[0];
          if (firstRange) {
            top = Math.max(0, view.coordsAtPos(firstRange.from).top - hostRect.top);
          }
        } catch {
          // A stale position during an editor transaction is recalculated on
          // the next transaction; keep the thread visible in the meantime.
        }
        return { key: thread.key, top };
      });

      if (commentOpen) {
        let composerTop = 0;
        if (commentSelection) {
          try {
            composerTop = Math.max(
              0,
              view.coordsAtPos(commentSelection.from).top - hostRect.top,
            );
          } catch {
            composerTop = Math.max(0, view.dom.getBoundingClientRect().top - hostRect.top);
          }
        } else {
          composerTop = Math.max(0, view.dom.getBoundingClientRect().top - hostRect.top);
        }
        anchors.push({ key: "__composer", top: composerTop });
      }
      anchors.sort((a, b) => a.top - b.top);

      const nextOffsets: Record<string, number> = {};
      let occupiedUntil = 0;
      for (const anchor of anchors) {
        const top = Math.max(anchor.top, occupiedUntil);
        nextOffsets[anchor.key] = top;
        const fallbackHeight = anchor.key === "__composer" ? 140 : 64;
        const height =
          commentCardRefs.current.get(anchor.key)?.getBoundingClientRect().height ?? fallbackHeight;
        occupiedUntil = top + height + 12;
      }

      const editorBottom = view.dom.getBoundingClientRect().bottom;
      const bodyHeight = Math.max(0, editorBottom - hostRect.top);
      const nextHeight = Math.max(bodyHeight, occupiedUntil + 20);
      setCommentOffsets((current) => {
        const keys = Object.keys(nextOffsets);
        if (
          keys.length === Object.keys(current).length &&
          keys.every((key) => Math.abs((current[key] ?? 0) - (nextOffsets[key] ?? 0)) < 1)
        ) return current;
        return nextOffsets;
      });
      setCommentRailHeight((current) => Math.abs(current - nextHeight) < 1 ? current : nextHeight);
    };

    let pendingFrame: number | null = null;
    const scheduleUpdatePositions = () => {
      if (pendingFrame !== null) return;
      pendingFrame = window.requestAnimationFrame(() => {
        pendingFrame = null;
        updatePositions();
      });
    };

    const resizeObserver = new ResizeObserver(scheduleUpdatePositions);
    const mutationObserver = new MutationObserver(scheduleUpdatePositions);
    resizeObserver.observe(host);

    const observeEditorView = () => {
      const view = getReadyEditorView(editor);
      if (!view) return;
      try {
        resizeObserver.observe(view.dom);
        // Deleting text can move later blocks while .note-body keeps its
        // min-height, so ResizeObserver alone does not report the new anchors.
        mutationObserver.observe(view.dom, {
          subtree: true,
          childList: true,
          characterData: true,
        });
      } catch {
        // The editor view may be detached while a note is being replaced.
      }
      scheduleUpdatePositions();
    };

    editor.on("create", observeEditorView);
    editor.on("transaction", scheduleUpdatePositions);
    observeEditorView();
    window.addEventListener("resize", scheduleUpdatePositions);
    return () => {
      editor.off("create", observeEditorView);
      editor.off("transaction", scheduleUpdatePositions);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      if (pendingFrame !== null) window.cancelAnimationFrame(pendingFrame);
      window.removeEventListener("resize", scheduleUpdatePositions);
    };
  }, [
    editor,
    commentThreads,
    commentOpen,
    commentSelection,
    editingCommentKey,
    commentDraft,
  ]);

  const openMathEditor = () => {
    const view = getReadyEditorView(editor);
    if (!view) return;
    const selection = view.state.selection;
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
    const view = getReadyEditorView(editor);
    if (!view || !mathTarget || !mathDraft.trim()) return;
    const { state } = view;
    const nodeType = state.schema.nodes.mathExpression;
    if (!nodeType) return;

    const latex = mathDraft.trim();
    if (
      !Number.isInteger(mathTarget.from) ||
      !Number.isInteger(mathTarget.to) ||
      mathTarget.from < 0 ||
      mathTarget.to < mathTarget.from ||
      mathTarget.to > state.doc.content.size
    ) return;
    let transaction = state.tr;

    if (mathTarget.isExistingNode) {
      const currentNode = state.doc.nodeAt(mathTarget.from);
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

    view.dispatch(transaction.scrollIntoView());
    view.focus();
    setMathOpen(false);
    setMathTarget(null);
  };

  const closeMathEditor = () => {
    setMathOpen(false);
    setMathTarget(null);
  };

  return (
    <div
      ref={toolbarRef}
      className="editing-toolbar"
      role="toolbar"
      aria-label="Note editing toolbar"
      aria-orientation="horizontal"
      onFocusCapture={handleToolbarFocusCapture}
      onKeyDown={handleToolbarKeyDown}
    >
      <div className="editing-toolbar__tools">
        <div className="editing-toolbar__group" role="group" aria-label="History">
          <ToolButton
            label="Undo"
            shortcut="Ctrl/Cmd + Z"
            icon={<Undo2 size={19} />}
            disabled={(!editor && !(canRestoreImage && onRestoreImage) && !(canUndoImageMove && onUndoImageMove)) || (!state.canUndo && !(canRestoreImage && onRestoreImage) && !(canUndoImageMove && onUndoImageMove))}
            onClick={() => {
              if (canUndoImageMove && onUndoImageMove) {
                onUndoImageMove();
                return;
              }
              if (canRestoreImage && onRestoreImage) {
                onRestoreImage();
                return;
              }
              if (!editor || !getReadyEditorView(editor)) return;
              editor.chain().focus().undo().run();
            }}
          />
          <ToolButton
            label="Redo"
            shortcut="Ctrl/Cmd + Shift + Z"
            icon={<Redo2 size={19} />}
            disabled={!editor || !state.canRedo}
            onClick={() => {
              if (!editor || !getReadyEditorView(editor)) return;
              editor.chain().focus().redo().run();
            }}
          />
        </div>

        <span className="editing-toolbar__separator" aria-hidden="true" />

        <div className="editing-toolbar__group" role="group" aria-label="Text formatting">
          <div className="editing-toolbar__heading-control" ref={headingControlRef}>
            <ToolButton
              label={lastHeadingLevel === null ? "Heading size" : `Heading ${lastHeadingLevel}`}
              icon={<HeadingToolbarIcon level={lastHeadingLevel} />}
              active={state.headingLevel !== null}
              disabled={!editorReady}
              hasPopup="menu"
              expanded={headingMenuOpen}
              onContextMenu={(event) => {
                if (!editorReady) return;
                event.preventDefault();
                setHighlightPickerOpen(false);
                setHeadingMenuOpen(true);
              }}
              onClick={() => {
                setHeadingMenuOpen(false);
                if (!editor || !getReadyEditorView(editor)) return;
                const level = lastHeadingLevel ?? 1;
                rememberHeadingLevel(level);
                const chain = editor.chain().focus();
                if (editor.isActive("heading", { level })) {
                  chain.setNode("paragraph").run();
                } else {
                  chain.setNode("heading", { level }).run();
                }
              }}
            />
            {headingMenuOpen && (
              <div
                className="editing-toolbar__heading-menu"
                role="menu"
                aria-label="Heading size"
              >
                {HEADING_LEVELS.map((level) => (
                  <button
                    key={level}
                    type="button"
                    role="menuitemradio"
                    aria-checked={lastHeadingLevel === level}
                    className={lastHeadingLevel === level ? "is-selected" : ""}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      if (!editor || !getReadyEditorView(editor)) return;
                      applyHeadingLevel(editor, level);
                      rememberHeadingLevel(level);
                      setHeadingMenuOpen(false);
                    }}
                  >
                    H{level}
                  </button>
                ))}
              </div>
            )}
          </div>

          <ToolButton
            label="Bold"
            shortcut="Ctrl/Cmd + B"
            icon={<Bold size={19} />}
            active={state.bold}
            disabled={!editorReady}
            onClick={() => {
              if (!editor || !getReadyEditorView(editor)) return;
              editor.chain().focus().toggleBold().run();
            }}
          />
          <ToolButton
            label="Italic"
            shortcut="Ctrl/Cmd + I"
            icon={<Italic size={19} />}
            active={state.italic}
            disabled={!editorReady}
            onClick={() => {
              if (!editor || !getReadyEditorView(editor)) return;
              editor.chain().focus().toggleMark("italic").run();
            }}
          />
          <ToolButton
            label="Underline"
            shortcut="Ctrl/Cmd + U"
            icon={<UnderlineIcon size={19} />}
            active={state.underline}
            disabled={!editorReady}
            onClick={() => {
              if (!editor || !getReadyEditorView(editor)) return;
              editor.chain().focus().toggleMark("underline").run();
            }}
          />
          <ToolButton
            label="Strikethrough"
            icon={<Strikethrough size={19} />}
            active={state.strike}
            disabled={!editorReady}
            onClick={() => {
              if (!editor || !getReadyEditorView(editor)) return;
              editor.chain().focus().toggleMark("strike").run();
            }}
          />
          <span className="editing-toolbar__separator" aria-hidden="true" />
          <div className="editing-toolbar__highlight-control">
            <ToolButton
              label="Highlight"
              icon={<Highlighter size={18} />}
              active={highlightModeEnabled}
              shortcut={highlightModeEnabled ? "Esc to exit" : undefined}
              disabled={!editorReady}
              onClick={toggleHighlight}
            />
            <div className="editing-toolbar__highlight-picker-control" ref={highlightControlRef}>
              <button
                type="button"
                className="editing-toolbar__highlight-dropdown"
                aria-label="Choose highlight color"
                tabIndex={-1}
                aria-expanded={highlightPickerOpen}
                title="Choose highlight color"
                disabled={!editorReady}
                onMouseDown={(event) => event.preventDefault()}
                onClick={toggleHighlightPicker}
              >
                <ChevronDown size={18} strokeWidth={2} aria-hidden="true" />
              </button>
              <div
                className="editing-toolbar__highlight-popover"
                hidden={!highlightPickerOpen}
                aria-hidden={!highlightPickerOpen}
              >
                <HighlightColorPicker
                  value={highlightColor}
                  onChange={applyHighlightColor}
                />
              </div>
            </div>
          </div>
          <span className="editing-toolbar__separator" aria-hidden="true" />
          <div className="editing-toolbar__comment-control">
            <ToolButton
              label="Comments"
              icon={<MessageSquare size={18} />}
              active={state.comment || commentOpen}
              disabled={!editorReady}
              onClick={openCommentPanel}
            />
          </div>
        </div>

        <span className="editing-toolbar__separator" aria-hidden="true" />

        <div className="editing-toolbar__group" role="group" aria-label="Block formatting">
          <ToolButton
            label="Quote"
            icon={<Quote size={19} />}
            active={state.blockquote}
            disabled={!editorReady}
            onClick={() => {
              if (!editor || !getReadyEditorView(editor)) return;
              editor.chain().focus().toggleWrap("blockquote").run();
            }}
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
            disabled={!editorReady}
            onClick={() => editor && cycleTextAlignment(editor)}
          />
          <ToolButton
            label="Drop cap"
            icon={<TextInitial size={19} />}
            active={state.dropCap}
            disabled={!editorReady}
            onClick={() => editor && toggleDropCap(editor)}
          />
          <ToolButton
            label="Bulleted list"
            icon={<List size={19} />}
            active={state.bulletList}
            disabled={!editorReady}
            onClick={() => editor && toggleList(editor, "bulletList")}
          />
          <ToolButton
            label="Numbered list"
            icon={<ListOrdered size={19} />}
            active={state.orderedList}
            disabled={!editorReady}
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
            disabled={!editorReady}
            onClick={() => editor && toggleList(editor, "taskList")}
          />
        </div>

        <span className="editing-toolbar__separator" aria-hidden="true" />

        <div className="editing-toolbar__group" role="group" aria-label="Insert">
          <ToolButton
            label="Insert table"
            icon={<Table2 size={19} />}
            disabled={!editorReady}
            onClick={() => {
              if (!editor || !getReadyEditorView(editor)) return;
              editor.chain().focus().insertContent(createTableContent()).run();
            }}
          />
          <ToolButton
            label="Link"
            icon={<Link size={18} />}
            active={state.link}
            disabled={!editorReady}
            onClick={() => editor && applyLink(editor)}
          />
          <ToolButton
            label="Inline code"
            icon={<Braces size={19} />}
            active={state.code}
            disabled={!editorReady}
            onClick={() => {
              if (!editor || !getReadyEditorView(editor)) return;
              editor.chain().focus().toggleMark("code").run();
            }}
          />
          <ToolButton
            label="Math expression"
            icon={<Sigma size={19} />}
            disabled={!editorReady}
            onClick={openMathEditor}
          />
          <ToolButton
            label="Clear formatting"
            icon={<Eraser size={19} />}
            disabled={!editorReady}
            onClick={() => editor && clearFormatting(editor)}
          />
        </div>
      </div>

      {editor && commentsVisible && document.getElementById("note-comments-sidebar") && createPortal(
        <div
          className="note-comments"
          ref={commentRailRef}
          style={{ height: commentRailHeight }}
          aria-label="Comments attached to note text"
        >
          <div className="note-comments__list">
            {commentThreads.map((thread) => (
              <article
                key={thread.key}
                ref={(element) => {
                  if (element) commentCardRefs.current.set(thread.key, element);
                  else commentCardRefs.current.delete(thread.key);
                }}
                className={[
                  "note-comments__card",
                  thread.key === selectedCommentKey ? "is-selected" : "",
                  thread.resolved ? "is-resolved" : "",
                ].filter(Boolean).join(" ")}
                style={{ top: commentOffsets[thread.key] ?? 0 }}
                onClick={() => setSelectedCommentKey(thread.key)}
              >
                <header className="note-comments__thread-header">
                  <span className="note-comments__thread-dot" aria-hidden="true" />
                  <strong>Comment</strong>
                  <span className="note-comments__thread-author">{thread.author}</span>
                  <span className="note-comments__thread-spacer" />
                  <button
                    type="button"
                    className="note-comments__resolve"
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleResolveComment(thread);
                    }}
                  >
                    {thread.resolved ? "Reopen" : "Resolve"}
                  </button>
                  <span className="note-comments__action-divider" />
                  <button
                    type="button"
                    className="note-comments__thread-action"
                    onClick={(event) => {
                      event.stopPropagation();
                      setSelectedCommentKey(thread.key);
                      startEditingComment(thread);
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="note-comments__thread-action"
                    onClick={(event) => {
                      event.stopPropagation();
                      removeComment(thread);
                    }}
                  >
                    Delete
                  </button>
                </header>

                {editingCommentKey === thread.key ? (
                  <form
                    className="note-comments__composer note-comments__composer--editing"
                    onSubmit={saveEditedComment}
                    onClick={(event) => event.stopPropagation()}
                  >
                    <label htmlFor={"edit-comment-" + thread.key}>Edit comment</label>
                    <textarea
                      id={"edit-comment-" + thread.key}
                      autoFocus
                      rows={3}
                      value={commentDraft}
                      onChange={(event) => setCommentDraft(event.target.value)}
                    />
                    <div className="note-comments__actions">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCommentKey(null);
                          setCommentDraft("");
                        }}
                      >
                        Cancel
                      </button>
                      <button type="submit" disabled={!commentDraft.trim()}>Save</button>
                    </div>
                  </form>
                ) : (
                  <p className="note-comments__root-text">{thread.text}</p>
                )}

                {thread.replies.length > 0 && (
                  <div className="note-comments__replies">
                    {thread.replies.map((reply) => (
                      <div className="note-comments__reply" key={reply.id}>
                        <span
                          className={[
                            "note-comments__avatar",
                            reply.id === animatedReplyId ? "is-arriving" : "",
                          ].filter(Boolean).join(" ")}
                          aria-hidden="true"
                        >
                          {initialsFor(reply.author)}
                        </span>
                        <div className="note-comments__reply-body">
                          <div className="note-comments__reply-meta">
                            <strong>{reply.author}</strong>
                            <time dateTime={reply.createdAt}>{formatReplyTime(reply.createdAt)}</time>
                          </div>
                          <p>{reply.text}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  className="note-comments__reply-form"
                  onSubmit={(event) => sendReply(event, thread)}
                  onClick={(event) => event.stopPropagation()}
                >
                  <span
                    className="note-comments__thread-dot note-comments__reply-pending-dot"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={replyDrafts[thread.key] ?? ""}
                    placeholder={thread.resolved ? "Reopen to reply…" : "Write a reply…"}
                    aria-label={"Reply to comment: " + thread.text}
                    disabled={thread.resolved}
                    onChange={(event) =>
                      setReplyDrafts((current) => ({ ...current, [thread.key]: event.target.value }))
                    }
                  />
                  <button
                    type="submit"
                    disabled={thread.resolved || !(replyDrafts[thread.key] ?? "").trim()}
                  >
                    Reply
                  </button>
                </form>
              </article>
            ))}

            {commentOpen && (
              <form
                ref={(element) => {
                  if (element) commentCardRefs.current.set("__composer", element);
                  else commentCardRefs.current.delete("__composer");
                }}
                className="note-comments__composer"
                style={{ top: commentOffsets["__composer"] ?? 0 }}
                onSubmit={saveNewComment}
              >
                {commentSelection ? (
                  <>
                    <label htmlFor="new-comment-text">Add a comment to selected text</label>
                    <textarea
                      id="new-comment-text"
                      autoFocus
                      rows={3}
                      value={commentDraft}
                      placeholder="Write a comment…"
                      onChange={(event) => setCommentDraft(event.target.value)}
                    />
                    <div className="note-comments__actions">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCommentSelection(null);
                          setCommentDraft("");
                          setCommentOpen(false);
                        }}
                      >
                        Cancel
                      </button>
                      <button type="submit" disabled={!commentDraft.trim()}>Add comment</button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="note-comments__quote">
                      Select text in the note, then choose Comments to attach a note.
                    </p>
                    <div className="note-comments__actions">
                      <button type="button" onClick={() => setCommentOpen(false)}>Close</button>
                    </div>
                  </>
                )}
              </form>
            )}
          </div>
        </div>,
        document.getElementById("note-comments-sidebar")!,
      )}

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

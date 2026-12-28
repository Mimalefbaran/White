import type { Editor } from "@tiptap/core";
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Braces, ClipboardPaste,
  ClipboardType, Copy, Eraser, Heading1, Heading2, Heading3, Heading4, Heading5,
  Heading6, Highlighter, Italic, Link, List, ListChecks, ListOrdered, Minus,
  Pilcrow, Quote, Redo2, Scissors, Strikethrough, TextSelect, Underline, Undo2,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { toggleList } from "./EditingToolbar";
import "../styles/editor-context-menu.css";

interface EditorContextMenuProps {
  editor: Editor | null;
  hasCopiedImage?: boolean;
  onPasteImage?: () => void;
  canUndoImageMove?: boolean;
  onUndoImageMove?: () => void;
  canRestoreImage?: boolean;
  onRestoreImage?: () => void;
}

/** Areas of .main that keep their own behaviour. */
const IGNORED = "button, a, input, textarea, select, aside, nav, .editor-toolbar-row, .page-image";
const MOD = /Mac/.test(navigator.platform) ? "⌘" : "Ctrl+";
const DEFAULT_HIGHLIGHT = "rgba(204, 169, 79, 0.38)";
const ALIGNMENTS = [
  { name: "Left", value: "left", Icon: AlignLeft },
  { name: "Center", value: "center", Icon: AlignCenter },
  { name: "Right", value: "right", Icon: AlignRight },
  { name: "Justify", value: "justify", Icon: AlignJustify },
] as const;

/** Right-click menu for editing the note and managing page-level image actions in .main. */
export function EditorContextMenu({
  editor,
  hasCopiedImage = false,
  onPasteImage,
  canUndoImageMove = false,
  onUndoImageMove,
  canRestoreImage = false,
  onRestoreImage,
}: EditorContextMenuProps) {
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAnchor(null);
    if (!editor) return;

    const open = (event: MouseEvent) => {
      const target = event.target instanceof Element
        ? event.target
        : event.target instanceof Node
          ? event.target.parentElement
          : null;
      if (
        !target ||
        event.defaultPrevented ||
        !editor.isEditable ||
        editor.isDestroyed ||
        !editor.isInitialized ||
        !target.closest(".main")
      ) return;

      const inText = editor.view.dom.contains(target);
      if (!inText && target.closest(IGNORED)) return;
      event.preventDefault();

      const { from, to, empty } = editor.state.selection;
      const hit = inText
        ? editor.view.posAtCoords({ left: event.clientX, top: event.clientY })
        : null;
      // Preserve an existing selection when the user right-clicks inside it.
      if (hit && (empty || hit.pos < from || hit.pos > to)) {
        editor.commands.setTextSelection(hit.pos);
      }
      setAnchor({ x: event.clientX, y: event.clientY });
    };

    // Keyboard users get the menu at the caret.
    const openAtCaret = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
      if (
        !editor.isEditable ||
        editor.isDestroyed ||
        !editor.isInitialized ||
        !(event.target instanceof Node) ||
        !editor.view.dom.contains(event.target)
      ) return;

      event.preventDefault();
      const caret = editor.view.coordsAtPos(editor.state.selection.from);
      setAnchor({ x: caret.left, y: caret.bottom });
    };

    // Listen on document so image-specific React handlers can prevent this menu.
    document.addEventListener("contextmenu", open);
    document.addEventListener("keydown", openAtCaret);
    return () => {
      document.removeEventListener("contextmenu", open);
      document.removeEventListener("keydown", openAtCaret);
    };
  }, [editor]);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!anchor || !menu) return;

    menu.style.left = `${Math.max(8, Math.min(anchor.x, window.innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(anchor.y, window.innerHeight - menu.offsetHeight - 8))}px`;
    menu.focus();

    const close = (event: Event) => {
      if (!(event.target instanceof Node) || !menu.contains(event.target)) setAnchor(null);
    };
    const events = ["pointerdown", "scroll", "resize", "blur"] as const;
    events.forEach((name) => window.addEventListener(name, close, true));
    return () => events.forEach((name) => window.removeEventListener(name, close, true));
  }, [anchor]);

  if (!anchor || !editor || editor.isDestroyed || !editor.isInitialized) return null;

  const run = (action: () => unknown) => () => {
    setAnchor(null);
    editor.view.focus();
    void action();
  };
  const selectionEmpty = editor.state.selection.empty;
  const activeAlignmentNode = editor.isActive("heading") ? "heading" : "paragraph";
  const activeAlignment = (editor.getAttributes(activeAlignmentNode).textAlign as string | undefined) ?? "left";

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      setAnchor(null);
      editor.view.focus();
      return;
    }

    const items = [...menuRef.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" || event.key === "ArrowRight" ? index + 1
      : event.key === "ArrowUp" || event.key === "ArrowLeft" ? Math.max(index, 0) - 1
      : event.key === "Home" ? 0
      : event.key === "End" ? -1
      : null;
    if (next === null || items.length === 0) return;
    event.preventDefault();
    items[(next + items.length) % items.length]?.focus();
  };

  const command = (
    label: string,
    Icon: typeof Copy,
    shortcut: string,
    action: () => unknown,
    disabled = false,
  ) => (
    <button type="button" role="menuitem" disabled={disabled} onClick={run(action)}>
      <Icon size={15} aria-hidden />
      <span>{label}</span>
      {shortcut ? <kbd>{shortcut}</kbd> : null}
    </button>
  );

  const toggle = (
    label: string,
    Icon: typeof Copy,
    active: boolean,
    action: () => unknown,
  ) => (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={active}
      aria-label={label}
      title={label}
      className={active ? "is-active" : ""}
      onClick={run(action)}
    >
      <Icon size={16} aria-hidden />
    </button>
  );

  const radio = (
    label: string,
    Icon: typeof Copy,
    active: boolean,
    action: () => unknown,
  ) => (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={active}
      className={active ? "is-active" : ""}
      onClick={run(action)}
    >
      <Icon size={15} aria-hidden />
      <span>{label}</span>
    </button>
  );

  const mark = (label: string, Icon: typeof Copy, name: string) =>
    toggle(label, Icon, editor.isActive(name), () =>
      editor.chain().focus().toggleMark(name).run());

  const heading = (level: 1 | 2 | 3 | 4 | 5 | 6, Icon: typeof Copy) => {
    const active = editor.isActive("heading", { level });
    return toggle(`Heading ${level}`, Icon, active, () => active
      ? editor.chain().focus().setNode("paragraph").run()
      : editor.chain().focus().setNode("heading", { level }).run());
  };

  const applyLink = () => {
    if (editor.isDestroyed || !editor.isInitialized) return;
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
      editor.chain().focus().insertContent({
        type: "text",
        text: trimmed,
        marks: [{ type: "link", attrs: { href } }],
      }).run();
    } else {
      editor.chain().focus().setMark("link", { href }).run();
    }
  };

  const clearFormatting = () => {
    editor.chain().focus().command(({ state, tr }) => {
      // Preserve comment annotations while clearing presentation marks.
      const commentMark = state.schema.marks.comment;
      const { from, to, empty, $from } = state.selection;

      if (empty) {
        const activeMarks = state.storedMarks ?? $from.marks();
        tr.setStoredMarks(activeMarks.filter((mark) => mark.type === commentMark));
      } else {
        for (const markType of Object.values(state.schema.marks)) {
          if (markType !== commentMark) tr.removeMark(from, to, markType);
        }
      }
      return true;
    }).clearNodes().run();
  };

  const align = (value: string) =>
    editor.chain().focus().updateAttributes(activeAlignmentNode, { textAlign: value }).run();

  return createPortal(
    <div
      ref={menuRef}
      className="editor-context-menu"
      role="menu"
      aria-label="Editor menu"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onMouseDown={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div role="group" aria-label="History">
        {command("Undo", Undo2, `${MOD}Z`, () => editor.chain().focus().undo().run(), !editor.can().undo())}
        {command("Redo", Redo2, `${MOD}Shift+Z`, () => editor.chain().focus().redo().run(), !editor.can().redo())}
      </div>
      <div role="separator" />
      {command("Cut", Scissors, `${MOD}X`, () => document.execCommand("cut"), selectionEmpty)}
      {command("Copy", Copy, `${MOD}C`, () => document.execCommand("copy"), selectionEmpty)}
      {command("Paste", ClipboardPaste, `${MOD}V`, () => window.kos.paste(false))}
      {command("Paste as plain text", ClipboardType, `${MOD}Shift+V`, () => window.kos.paste(true))}
      {command("Select all", TextSelect, `${MOD}A`, () => editor.commands.selectAll())}
      <div role="separator" />
      <div role="group" aria-label="Text style">
        {mark("Bold", Bold, "bold")}
        {mark("Italic", Italic, "italic")}
        {mark("Underline", Underline, "underline")}
        {mark("Strikethrough", Strikethrough, "strike")}
        {mark("Inline code", Braces, "code")}
        {toggle("Highlight", Highlighter, editor.isActive("highlight"), () =>
          editor.isActive("highlight")
            ? editor.chain().focus().unsetMark("highlight").run()
            : editor.chain().focus().setMark("highlight", { color: DEFAULT_HIGHLIGHT }).run())}
      </div>
      <div role="separator" />
      {command("Add or edit link", Link, "", applyLink)}
      {command("Remove link", Link, "", () => editor.chain().focus().unsetMark("link").run(), !editor.isActive("link"))}
      {command("Insert horizontal divider", Minus, "", () =>
        editor.chain().focus().insertContent({ type: "horizontalRule" }).run())}
      <div role="separator" />
      <div role="group" aria-label="Block type">
        {toggle("Paragraph", Pilcrow, editor.isActive("paragraph"),
          () => editor.chain().focus().setNode("paragraph").run())}
        {heading(1, Heading1)}
        {heading(2, Heading2)}
        {heading(3, Heading3)}
        {heading(4, Heading4)}
        {heading(5, Heading5)}
        {heading(6, Heading6)}
        {toggle("Bulleted list", List, editor.isActive("bulletList"),
          () => toggleList(editor, "bulletList"))}
        {toggle("Numbered list", ListOrdered, editor.isActive("orderedList"),
          () => toggleList(editor, "orderedList"))}
        {toggle("Checklist", ListChecks, editor.isActive("taskList"),
          () => toggleList(editor, "taskList"))}
        {toggle("Quote", Quote, editor.isActive("blockquote"),
          () => editor.chain().focus().toggleWrap("blockquote").run())}
      </div>
      <div role="separator" />
      <div role="group" aria-label="Text alignment" className="editor-context-menu__alignment">
        {ALIGNMENTS.map(({ name, value, Icon }) =>
          radio(name, Icon, activeAlignment === value, () => align(value)))}
      </div>
      <div role="separator" />
      {command("Clear formatting", Eraser, "", clearFormatting)}
      <div role="separator" />
      {command("Paste image", ClipboardPaste, "", () => onPasteImage?.(), !hasCopiedImage)}
      {canUndoImageMove && onUndoImageMove
        ? command("Undo image move", Undo2, "", onUndoImageMove)
        : null}
      {canRestoreImage && onRestoreImage
        ? command("Restore removed image", Redo2, "", onRestoreImage)
        : null}
    </div>,
    document.body,
  );
}

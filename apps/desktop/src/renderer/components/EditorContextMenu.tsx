import type { Editor } from "@tiptap/core";
import {
  Bold, ClipboardPaste, ClipboardType, Copy, Heading1, Heading2, Heading3, Italic, List,
  ListChecks, ListOrdered, Pilcrow, Quote, Scissors, Strikethrough, TextSelect, Underline,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { toggleList } from "./EditingToolbar";
import "../styles/editor-context-menu.css";

/** Areas of .main that keep their own behaviour. */
const IGNORED = "button, a, input, textarea, select, aside, nav, .editor-toolbar-row, .page-image";
const MOD = /Mac/.test(navigator.platform) ? "⌘" : "Ctrl+";

/** Right-click menu for the note area in .main. */
export function EditorContextMenu({ editor }: { editor: Editor | null }) {
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAnchor(null);
    if (!editor) return;
    // On document, so React handlers (the image menu) run first and can claim the event.
    const open = (event: MouseEvent) => {
      const target = event.target as Element;
      if (event.defaultPrevented || !editor.isEditable || !target.closest(".main")) return;
      const inText = editor.view.dom.contains(target);
      if (!inText && target.closest(IGNORED)) return;
      event.preventDefault();

      const { from, to, empty } = editor.state.selection;
      const hit = inText
        ? editor.view.posAtCoords({ left: event.clientX, top: event.clientY })
        : null;
      if (hit && (empty || hit.pos < from || hit.pos > to)) editor.commands.setTextSelection(hit.pos);
      setAnchor({ x: event.clientX, y: event.clientY });
    };
    // Keyboard users get the menu at the caret.
    const openAtCaret = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
      if (!editor.isEditable || !editor.view.dom.contains(event.target as Node)) return;
      event.preventDefault();
      const caret = editor.view.coordsAtPos(editor.state.selection.from);
      setAnchor({ x: caret.left, y: caret.bottom });
    };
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

  if (!anchor || !editor) return null;

  const run = (action: () => unknown) => () => {
    setAnchor(null);
    editor.view.focus();
    void action();
  };
  const empty = editor.state.selection.empty;

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      run(() => undefined)();
      return;
    }
    const items = [...menuRef.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" || event.key === "ArrowRight" ? index + 1
      : event.key === "ArrowUp" || event.key === "ArrowLeft" ? Math.max(index, 0) - 1
      : event.key === "Home" ? 0
      : event.key === "End" ? -1
      : null;
    if (next === null) return;
    event.preventDefault();
    items[(next + items.length) % items.length]?.focus();
  };

  const command = (
    label: string, Icon: typeof Copy, shortcut: string, action: () => unknown, disabled = false,
  ) => (
    <button type="button" role="menuitem" disabled={disabled} onClick={run(action)}>
      <Icon size={15} aria-hidden />
      <span>{label}</span>
      <kbd>{shortcut}</kbd>
    </button>
  );
  const toggle = (label: string, Icon: typeof Copy, active: boolean, action: () => unknown) => (
    <button
      type="button" role="menuitemcheckbox" aria-checked={active}
      aria-label={label} title={label} onClick={run(action)}
    >
      <Icon size={16} aria-hidden />
    </button>
  );
  const mark = (label: string, Icon: typeof Copy, name: string) =>
    toggle(label, Icon, editor.isActive(name), () => editor.chain().focus().toggleMark(name).run());
  const heading = (level: 1 | 2 | 3, Icon: typeof Copy) => {
    const active = editor.isActive("heading", { level });
    return toggle(`Heading ${level}`, Icon, active, () => active
      ? editor.chain().focus().setNode("paragraph").run()
      : editor.chain().focus().setNode("heading", { level }).run());
  };

  return createPortal(
    <div
      ref={menuRef} className="editor-context-menu" role="menu" aria-label="Editor menu"
      tabIndex={-1} onKeyDown={onKeyDown}
      onMouseDown={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {command("Cut", Scissors, `${MOD}X`, () => document.execCommand("cut"), empty)}
      {command("Copy", Copy, `${MOD}C`, () => document.execCommand("copy"), empty)}
      {command("Paste", ClipboardPaste, `${MOD}V`, () => window.kos.paste(false))}
      {command("Paste as plain text", ClipboardType, `${MOD}Shift+V`, () => window.kos.paste(true))}
      {command("Select all", TextSelect, `${MOD}A`, () => editor.commands.selectAll())}
      <div role="separator" />
      <div role="group" aria-label="Text style">
        {mark("Bold", Bold, "bold")}
        {mark("Italic", Italic, "italic")}
        {mark("Underline", Underline, "underline")}
        {mark("Strikethrough", Strikethrough, "strike")}
      </div>
      <div role="separator" />
      <div role="group" aria-label="Block type">
        {toggle("Paragraph", Pilcrow, editor.isActive("paragraph"),
          () => editor.chain().focus().setNode("paragraph").run())}
        {heading(1, Heading1)}
        {heading(2, Heading2)}
        {heading(3, Heading3)}
        {toggle("Bulleted list", List, editor.isActive("bulletList"),
          () => toggleList(editor, "bulletList"))}
        {toggle("Numbered list", ListOrdered, editor.isActive("orderedList"),
          () => toggleList(editor, "orderedList"))}
        {toggle("Checklist", ListChecks, editor.isActive("taskList"),
          () => toggleList(editor, "taskList"))}
        {toggle("Quote", Quote, editor.isActive("blockquote"),
          () => editor.chain().focus().toggleWrap("blockquote").run())}
      </div>
    </div>,
    document.body,
  );
}

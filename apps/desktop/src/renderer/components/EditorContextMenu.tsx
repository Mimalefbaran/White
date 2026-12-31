import type { Editor } from "@tiptap/core";
import {
  ClipboardPaste, ClipboardType, Copy, ExternalLink, Link2, Minus, Scissors, TextSelect, Table2, Rows3, Columns3, Trash2,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent as ReactFocusEvent, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { addColumnAfter, addColumnBefore, addRowAfter, addRowBefore, deleteColumn, deleteRow, deleteTable, isInTable, toggleHeader } from "@tiptap/pm/tables";
import "../styles/editor-context-menu.css";

const MOD = /Mac/.test(navigator.platform) ? "⌘" : "Ctrl+";

/** Only protocols handled by Electron's validated external-link route are accepted. */
function safeLinkHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw, window.location.href);
    return ["http:", "https:", "mailto:", "tel:"].includes(url.protocol)
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function openExternalLink(href: string) {
  // A real anchor click deliberately goes through Electron's existing
  // setWindowOpenHandler and URL validation; the renderer never opens a URL itself.
  const link = document.createElement("a");
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
}

function copyPlainText(value: string) {
  const field = document.createElement("textarea");
  field.value = value;
  field.readOnly = true;
  field.setAttribute("aria-hidden", "true");
  field.style.position = "fixed";
  field.style.inset = "0 auto auto 0";
  field.style.width = "1px";
  field.style.height = "1px";
  field.style.opacity = "0";
  field.style.pointerEvents = "none";
  document.body.append(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (!copied) window.alert("Could not copy the link address.");
}

/** Right-click actions that are specific to selected text or the clicked link. */
export function EditorContextMenu({
  editor,
  onDeleteNote,
  deleteDisabled = false,
}: {
  editor: Editor | null;
  onDeleteNote?: () => void | Promise<void>;
  deleteDisabled?: boolean;
}) {
  const [anchor, setAnchor] = useState<{
    x: number;
    y: number;
    linkHref: string | null;
    inTable: boolean;
  } | null>(null);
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
        !editor.isInitialized
      ) return;

      // This menu belongs to note text only: never replace page, image, toolbar
      // or other controls' own context menus.
      const inText = editor.view.dom.contains(target);
      if (!inText) return;
      event.preventDefault();

      const clickedLink = target.closest<HTMLAnchorElement>("a.note-link[href], a[href]");
      const linkHref = safeLinkHref(clickedLink?.href);
      const inTable = Boolean(target.closest("table"));
      const { from, to, empty } = editor.state.selection;
      const hit = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
      // Preserve an existing selection when the user right-clicks inside it.
      if (hit && (empty || hit.pos < from || hit.pos > to)) {
        editor.commands.setTextSelection(hit.pos);
      }
      setAnchor({ x: event.clientX, y: event.clientY, linkHref, inTable });
    };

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
      const href = safeLinkHref(editor.getAttributes("link").href as string | null | undefined);
      setAnchor({ x: caret.left, y: caret.bottom, linkHref: href, inTable: isInTable(editor.state) });
    };

    document.addEventListener("contextmenu", open);
    document.addEventListener("keydown", openAtCaret);
    return () => {
      document.removeEventListener("contextmenu", open);
      document.removeEventListener("keydown", openAtCaret);
    };
  }, [editor]);

  const updateIndicator = (button: HTMLButtonElement | null) => {
    const menu = menuRef.current;
    if (!menu || !button) return;
    const menuRect = menu.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    menu.style.setProperty(
      "--menu-indicator-y",
      `${buttonRect.top - menuRect.top + (buttonRect.height - 28) / 2}px`,
    );
  };

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!anchor || !menu) return;

    menu.style.left = `${Math.max(8, Math.min(anchor.x, window.innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(anchor.y, window.innerHeight - menu.offsetHeight - 8))}px`;
    const firstItem = menu.querySelector<HTMLButtonElement>("button[role=menuitem]:not(:disabled)");
    firstItem?.focus({ preventScroll: true });
    updateIndicator(firstItem);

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

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      setAnchor(null);
      editor.view.focus();
      return;
    }

    const items = [...menuRef.current!.querySelectorAll<HTMLButtonElement>("button[role=menuitem]:not(:disabled)")];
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

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element
      ? event.target.closest<HTMLButtonElement>("button[role=menuitem]:not(:disabled)")
      : null;
    updateIndicator(target);
  };

  const onFocusCapture = (event: ReactFocusEvent<HTMLDivElement>) => {
    const target = event.target instanceof HTMLButtonElement ? event.target : null;
    updateIndicator(target);
  };

  const command = (
    label: string,
    Icon: typeof Copy,
    shortcut: string,
    action: () => unknown,
    disabled = false,
  ) => (
    <button type="button" role="menuitem" aria-label={label} disabled={disabled} onClick={run(action)}>
      <span className="editor-context-menu__item-main">
        <Icon aria-hidden />
        <span>{label}</span>
      </span>
      {shortcut ? <kbd className="editor-context-menu__shortcut">{shortcut}</kbd> : null}
    </button>
  );

  const selectionEmpty = editor.state.selection.empty;

  return createPortal(
    <div
      ref={menuRef}
      className="editor-context-menu"
      role="menu"
      aria-label="Text actions"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onPointerMove={onPointerMove}
      onFocusCapture={onFocusCapture}
      onMouseDown={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="editor-context-menu__heading">TEXT</div>
      {command("Cut", Scissors, `${MOD}X`, () => document.execCommand("cut"), selectionEmpty)}
      {command("Copy", Copy, `${MOD}C`, () => document.execCommand("copy"), selectionEmpty)}
      {command("Paste", ClipboardPaste, `${MOD}V`, () => window.kos.paste(false))}
      {command("Paste as plain text", ClipboardType, `${MOD}Shift+V`, () => window.kos.paste(true))}
      {command("Select all", TextSelect, `${MOD}A`, () => editor.commands.selectAll())}
      <div className="editor-context-menu__separator" role="separator" />
      {command("Insert horizontal divider", Minus, "", () =>
        editor.chain().focus().insertContent({ type: "horizontalRule" }).run())}
      {anchor.inTable ? (
        <>
          <div className="editor-context-menu__separator" role="separator" />
          <div className="editor-context-menu__heading">TABLE</div>
          {command("Insert row above", Rows3, "", () => addRowBefore(editor.state, editor.view.dispatch))}
          {command("Insert row below", Rows3, "", () => addRowAfter(editor.state, editor.view.dispatch))}
          {command("Insert column before", Columns3, "", () => addColumnBefore(editor.state, editor.view.dispatch))}
          {command("Insert column after", Columns3, "", () => addColumnAfter(editor.state, editor.view.dispatch))}
          {command("Toggle header row", Table2, "", () => toggleHeader("row")(editor.state, editor.view.dispatch))}
          {command("Delete row", Trash2, "", () => deleteRow(editor.state, editor.view.dispatch))}
          {command("Delete column", Trash2, "", () => deleteColumn(editor.state, editor.view.dispatch))}
          {command("Delete table", Trash2, "", () => deleteTable(editor.state, editor.view.dispatch))}
        </>
      ) : null}
      {anchor.linkHref ? (
        <>
          <div className="editor-context-menu__separator" role="separator" />
          <div className="editor-context-menu__heading">LINK</div>
          {command("Open link", ExternalLink, "", () => openExternalLink(anchor.linkHref!))}
          {command("Copy link address", Link2, "", () => copyPlainText(anchor.linkHref!))}
        </>
      ) : null}
      {onDeleteNote ? (
        <>
          <div className="editor-context-menu__separator" role="separator" />
          {command("Delete", Trash2, "", onDeleteNote, deleteDisabled)}
        </>
      ) : null}
    </div>,
    document.body,
  );
}

import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { Document } from "@tiptap/extension-document";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Text } from "@tiptap/extension-text";
import { Bold } from "@tiptap/extension-bold";
import { HorizontalRule } from "@tiptap/extension-horizontal-rule";
import { UniqueID } from "@tiptap/extension-unique-id";
import { TrailingNode, UndoRedo } from "@tiptap/extensions";
import { createUuidV7Generator, type PMNode } from "@kos/domain";

const newBlockId = createUuidV7Generator({
  nowMs: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
});

type EditorCommand = "bold" | "undo" | "redo" | "divider";

interface NoteEditorProps {
  initialDoc: PMNode;
  onChange: (doc: PMNode) => void;
}

/**
 * The note body. The schema is exactly what the design shows today:
 * paragraphs, bold text and a horizontal rule. Further block types are added
 * together with their designs. Every block carries a stable UUIDv7 id.
 */
export function NoteEditor({ initialDoc, onChange }: NoteEditorProps) {
  const editor = useEditor({
    extensions: [
      Document,
      Paragraph.configure({ HTMLAttributes: { dir: "auto" } }),
      Text,
      Bold,
      HorizontalRule,
      UndoRedo,
      TrailingNode,
      UniqueID.configure({
        types: ["paragraph", "horizontalRule"],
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
    if (!editor) return;
    const runCommand = (event: Event) => {
      const command = (event as CustomEvent<EditorCommand>).detail;
      const chain = editor.chain().focus();
      switch (command) {
        case "bold":
          chain.toggleBold().run();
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

  useEffect(() => () => editor?.destroy(), [editor]);

  return <EditorContent editor={editor} className="note-editor" />;
}

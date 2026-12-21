import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { Document } from "@tiptap/extension-document";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Text } from "@tiptap/extension-text";
import { Bold } from "@tiptap/extension-bold";
import { HorizontalRule } from "@tiptap/extension-horizontal-rule";
import { UniqueID } from "@tiptap/extension-unique-id";
import { TrailingNode, UndoRedo } from "@tiptap/extensions";
import { createUuidV7Generator, type NotePageImage, type PMNode } from "@kos/domain";
import { calculatePageImageTextWraps, type PageImageTextWrap } from "./page-image-text-flow";

const newBlockId = createUuidV7Generator({
  nowMs: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
});

interface NoteEditorProps {
  initialDoc: PMNode;
  images: NotePageImage[];
  pageRef: RefObject<HTMLDivElement | null>;
  /** Re-measure when content above the editor changes its vertical position. */
  layoutVersion: string;
  onChange: (doc: PMNode) => void;
}

function sameWraps(a: PageImageTextWrap[], b: PageImageTextWrap[]): boolean {
  return a.length === b.length && a.every((item, index) => {
    const other = b[index];
    return item.id === other.id &&
      item.side === other.side &&
      item.width === other.width &&
      item.height === other.height &&
      item.marginTop === other.marginTop &&
      item.shapeOutside === other.shapeOutside;
  });
}

/**
 * The note body. Page images stay independently positioned and persisted;
 * invisible CSS-shape floats make the editable text flow around their frames.
 */
export function NoteEditor({ initialDoc, images, pageRef, layoutVersion, onChange }: NoteEditorProps) {
  const flowRef = useRef<HTMLDivElement>(null);
  const [textWraps, setTextWraps] = useState<PageImageTextWrap[]>([]);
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

  useLayoutEffect(() => {
    const measure = () => {
      const page = pageRef.current;
      const flow = flowRef.current;
      if (!page || !flow) return;

      const next = calculatePageImageTextWraps(
        images,
        page.getBoundingClientRect(),
        flow.getBoundingClientRect(),
      );
      setTextWraps((current) => sameWraps(current, next) ? current : next);
    };

    measure();

    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (observer && pageRef.current) observer.observe(pageRef.current);
    if (observer && flowRef.current) observer.observe(flowRef.current);
    window.addEventListener("resize", measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [images, pageRef, layoutVersion]);

  useEffect(() => () => editor?.destroy(), [editor]);

  return (
    <div ref={flowRef} className="note-editor">
      {textWraps.map((wrap) => (
        <span
          key={wrap.id}
          className="note-editor__exclusion"
          data-page-image-exclusion={wrap.id}
          aria-hidden="true"
          style={{
            float: wrap.side,
            width: wrap.width,
            height: wrap.height,
            marginTop: wrap.marginTop,
            marginLeft: 0,
            marginRight: 0,
            marginBottom: 0,
            shapeOutside: wrap.shapeOutside as CSSProperties["shapeOutside"],
          }}
        />
      ))}
      <EditorContent editor={editor} />
    </div>
  );
}

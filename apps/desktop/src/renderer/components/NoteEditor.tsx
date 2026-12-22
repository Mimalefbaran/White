import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { Extension } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { Document } from "@tiptap/extension-document";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Text } from "@tiptap/extension-text";
import { Bold } from "@tiptap/extension-bold";
import { HorizontalRule } from "@tiptap/extension-horizontal-rule";
import { UniqueID } from "@tiptap/extension-unique-id";
import { TrailingNode, UndoRedo } from "@tiptap/extensions";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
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
      item.shapeOutside === other.shapeOutside;
  });
}

function createImageFlowExtension(wrapsRef: { current: PageImageTextWrap[] }) {
  const pluginKey = new PluginKey("noteImageTextFlow");
  const extension = Extension.create({
    name: "noteImageTextFlow",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: pluginKey,
          props: {
            decorations(state) {
              const decorations = wrapsRef.current.map((wrap) =>
                Decoration.widget(0, () => {
                  const spacer = document.createElement("span");
                  spacer.className = "note-body__image-exclusion";
                  spacer.setAttribute("aria-hidden", "true");
                  spacer.style.display = "block";
                  spacer.style.cssFloat = wrap.side;
                  spacer.style.width = `${wrap.width}px`;
                  spacer.style.height = `${wrap.height}px`;
                  spacer.style.margin = "0";
                  spacer.style.shapeOutside = wrap.shapeOutside;
                  spacer.style.visibility = "hidden";
                  spacer.style.pointerEvents = "none";
                  spacer.style.userSelect = "none";
                  return spacer;
                }, {
                  key: [
                    wrap.id,
                    wrap.side,
                    wrap.width,
                    wrap.height,
                    wrap.shapeOutside,
                  ].join(":"),
                  side: -1,
                }),
              );
              return DecorationSet.create(state.doc, decorations);
            },
          },
        }),
      ];
    },
  });

  return { extension, pluginKey };
}

/**
 * Floats are ProseMirror widget decorations, placed inside the actual
 * contenteditable root. This makes the very first line and every following
 * line participate in the same browser float layout.
 */
export function NoteEditor({ initialDoc, images, pageRef, layoutVersion, onChange }: NoteEditorProps) {
  const wrapsRef = useRef<PageImageTextWrap[]>([]);
  const imagesRef = useRef(images);
  const measureRef = useRef<() => void>(() => {});
  imagesRef.current = images;
  const { extension: imageFlowExtension, pluginKey } = useMemo(
    () => createImageFlowExtension(wrapsRef),
    [],
  );
  const extensions = useMemo(() => [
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
    imageFlowExtension,
  ], [imageFlowExtension]);

  const editor = useEditor({
    extensions,
    content: initialDoc,
    editorProps: {
      attributes: { class: "note-body", spellcheck: "false", "aria-label": "Note body" },
    },
    onUpdate: ({ editor: ed }) => onChange(ed.getJSON() as PMNode),
  });

  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed) return;

    const measure = () => {
      const page = pageRef.current;
      const textRoot = editor.view.dom;
      if (!page || !textRoot.isConnected) return;

      const next = calculatePageImageTextWraps(
        imagesRef.current,
        page.getBoundingClientRect(),
        textRoot.getBoundingClientRect(),
      );

      if (!sameWraps(wrapsRef.current, next)) {
        wrapsRef.current = next;
        editor.view.dispatch(editor.state.tr.setMeta(pluginKey, "refresh-image-wraps"));
      }
    };

    measureRef.current = measure;
    measure();

    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (observer && pageRef.current) observer.observe(pageRef.current);
    if (observer) observer.observe(editor.view.dom);
    window.addEventListener("resize", measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      measureRef.current = () => {};
    };
  }, [editor, pageRef, layoutVersion, pluginKey]);

  // Recalculate for new image geometry without tearing down and recreating the
  // ResizeObserver on every pointer-move event.
  useLayoutEffect(() => {
    measureRef.current();
  }, [images]);

  useEffect(() => () => editor?.destroy(), [editor]);

  return (
    <div className="note-editor">
      <EditorContent editor={editor} />
    </div>
  );
}

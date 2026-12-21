import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { NotePageImage } from "@kos/domain";
import { ChevronDown, FolderClosed, Plus, Smile, Tag } from "lucide-react";
import { calculateHeaderFlowLayout, type HeaderFlowLayout } from "./header-image-flow";
import { Glyph } from "./Glyph";

interface NoteHeaderProps {
  title: string;
  images: NotePageImage[];
  pageRef: RefObject<HTMLDivElement | null>;
  onTitleChange: (title: string) => void;
  folderNoteLabel: string;
  tagLabel: string;
}

const DEFAULT_LAYOUT: HeaderFlowLayout = {
  left: 0,
  width: 0,
  topOffset: 0,
  titleFontSize: 48,
};

/**
 * The header occupies a safe editorial lane when free-positioned images
 * intersect it. Each image move/resize is remeasured immediately.
 */
export function NoteHeader({
  title,
  images,
  pageRef,
  onTitleChange,
  folderNoteLabel,
  tagLabel,
}: NoteHeaderProps) {
  const headerRef = useRef<HTMLElement>(null);
  const [layout, setLayout] = useState<HeaderFlowLayout>(DEFAULT_LAYOUT);

  useLayoutEffect(() => {
    const header = headerRef.current;
    const page = pageRef.current;
    const container = header?.parentElement;
    if (!header || !page || !container) return;

    const measure = () => {
      const currentHeader = headerRef.current;
      const currentPage = pageRef.current;
      const currentContainer = currentHeader?.parentElement;
      if (!currentHeader || !currentPage || !currentContainer) return;

      const containerRect = currentContainer.getBoundingClientRect();
      const pageRect = currentPage.getBoundingClientRect();
      const next = calculateHeaderFlowLayout(
        images,
        { left: pageRect.left, top: pageRect.top },
        {
          left: containerRect.left,
          top: containerRect.top,
          width: containerRect.width,
          height: Math.max(currentHeader.scrollHeight, currentHeader.getBoundingClientRect().height),
        },
      );

      setLayout((current) =>
        current.left === next.left &&
        current.width === next.width &&
        current.topOffset === next.topOffset &&
        current.titleFontSize === next.titleFontSize
          ? current
          : next,
      );
    };

    measure();

    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (observer) {
      observer.observe(container);
      observer.observe(header);
    }
    window.addEventListener("resize", measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [images, pageRef]);

  const headerStyle = {
    width: layout.width > 0 ? layout.width : "100%",
    marginInlineStart: layout.left,
    marginTop: layout.topOffset,
    "--note-title-font-size": `${layout.titleFontSize}px`,
  } as CSSProperties;

  return (
    <header ref={headerRef} className="note-header" style={headerStyle}>
      <div className="note-header__actions">
        <button type="button" className="note-action">
          <Glyph icon={Smile} size={12} stroke={1} />
          <span>Add Icon</span>
        </button>
      </div>

      <input
        className="note-title"
        value={title}
        onChange={(event) => onTitleChange(event.target.value)}
        maxLength={1000}
        spellCheck={false}
        dir="auto"
        aria-label="Title"
      />

      <div className="properties">
        <button type="button" className="properties__toggle" aria-label="Toggle properties">
          <Glyph icon={ChevronDown} size={10} stroke={1.5} />
        </button>
        <div className="chip chip--strong">
          <Glyph icon={FolderClosed} size={10} stroke={1} />
          <span>{folderNoteLabel}</span>
        </div>
        <div className="chip chip--muted">
          <Glyph icon={Tag} size={10} stroke={1} />
          <span>{tagLabel}</span>
        </div>
      </div>

      <button type="button" className="new-property">
        <Glyph icon={Plus} size={10} stroke={1} />
        <span>New Property</span>
      </button>
    </header>
  );
}

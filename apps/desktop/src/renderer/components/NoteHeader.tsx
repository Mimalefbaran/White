import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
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
  const imagesRef = useRef(images);
  const layoutRef = useRef<HeaderFlowLayout>(DEFAULT_LAYOUT);
  const measureRef = useRef<() => void>(() => {});
  const [layout, setLayout] = useState<HeaderFlowLayout>(DEFAULT_LAYOUT);

  // Keep observer callbacks stable while the image is being dragged.
  imagesRef.current = images;
  layoutRef.current = layout;

  useEffect(() => {
    const measure = () => {
      const currentHeader = headerRef.current;
      const currentPage = pageRef.current;
      const currentContainer = currentHeader?.parentElement;
      if (!currentHeader || !currentPage || !currentContainer) return;

      const containerRect = currentContainer.getBoundingClientRect();
      const pageRect = currentPage.getBoundingClientRect();
      // The vertical displacement is padding, not margin. The parent and
      // measurement origin therefore remain fixed while the heading moves
      // below a centred image. Remove that padding from the measured content
      // height so the next pass evaluates the same natural header band.
      const appliedOffset = layoutRef.current.topOffset;
      const measuredHeight = Math.max(
        currentHeader.scrollHeight,
        currentHeader.getBoundingClientRect().height,
      );
      const naturalHeaderHeight = Math.max(0, measuredHeight - appliedOffset);

      const next = calculateHeaderFlowLayout(
        imagesRef.current,
        { left: pageRect.left, top: pageRect.top },
        {
          left: containerRect.left,
          top: containerRect.top,
          width: containerRect.width,
          height: naturalHeaderHeight,
        },
        undefined,
        Number.parseFloat(getComputedStyle(currentHeader.firstElementChild!).marginTop) || 0,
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

    // Register the callback before checking refs. In React's layout phase a
    // child can run before the parent DOM ref is attached; the image-change
    // layout effect must still be able to measure once that ref is available.
    measureRef.current = measure;

    const header = headerRef.current;
    const page = pageRef.current;
    const container = header?.parentElement;
    if (!header || !page || !container) return;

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
      measureRef.current = () => {};
    };
  }, [pageRef]);

  useLayoutEffect(() => {
    measureRef.current();
  }, [images]);

  const headerStyle = {
    width: layout.width > 0 ? layout.width : "100%",
    // layout.left is a physical x offset from the container's left edge.
    marginLeft: layout.left,
    // Padding expands the header in normal flow without moving its parent.
    // A changing top margin could collapse into .note-content and make the
    // observer alternate between the original and displaced positions.
    marginTop: 0,
    paddingTop: layout.topOffset,
    "--note-title-font-size": `${layout.titleFontSize}px`,
  } as CSSProperties;

  return (
    <header ref={headerRef} className="note-header" style={headerStyle}>
      <div className="note-header__actions">
        <button type="button" className="note-action" disabled>
          <Glyph icon={Smile} size={14} stroke={1.5} />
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
        <button type="button" className="properties__toggle" aria-label="Toggle properties" disabled>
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

      <button type="button" className="new-property" disabled>
        <Glyph icon={Plus} size={14} stroke={1.5} />
        <span>New Property</span>
      </button>
    </header>
  );
}

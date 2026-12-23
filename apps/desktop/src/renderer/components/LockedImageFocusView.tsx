import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { NotePageImage, PMNode } from "@kos/domain";

type TextDirection = "ltr" | "rtl";

interface FocusParagraph {
  id: string;
  node: PMNode;
  text: string;
  direction: TextDirection;
}

interface LockedImageFocusViewProps {
  image: NotePageImage;
  images: readonly NotePageImage[];
  sourceSize: { width: number; height: number };
  doc: PMNode;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
}

const RTL_CHAR = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u;
const LETTER_CHAR = /\p{Letter}/u;

function getNodeText(node: PMNode): string {
  return (node.text ?? "") + (node.content ?? []).map(getNodeText).join("");
}

export function getTextDirection(text: string): TextDirection {
  for (const character of text) {
    if (!LETTER_CHAR.test(character)) continue;
    return RTL_CHAR.test(character) ? "rtl" : "ltr";
  }
  return "ltr";
}

function renderInline(node: PMNode, key: string): ReactNode {
  if (node.type === "hardBreak") return <br key={key} />;
  if (node.type === "text") {
    const value = node.text ?? "";
    return node.marks?.some((mark) => mark.type === "bold")
      ? <strong key={key}>{value}</strong>
      : <span key={key}>{value}</span>;
  }
  return (node.content ?? []).map((child, index) => renderInline(child, key + "-" + index));
}

function FocusParagraphView({ paragraph }: { paragraph: FocusParagraph }) {
  return (
    <p
      className={paragraph.id.startsWith("image-caption-") ? "locked-image-focus__image-caption" : undefined}
      dir={paragraph.direction}
      data-text-direction={paragraph.direction}
    >
      {(paragraph.node.content ?? []).map((node, index) =>
        renderInline(node, paragraph.id + "-" + index)
      )}
    </p>
  );
}

export function LockedImageFocusView({
  image,
  images,
  sourceSize,
  doc,
  onClose,
  onPrevious,
  onNext,
}: LockedImageFocusViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const lockedImages = useMemo(() => images.filter((item) => item.locked), [images]);
  const activeIndex = lockedImages.findIndex((item) => item.id === image.id);
  const sourceWidth = sourceSize.width > 0 ? sourceSize.width : image.width;
  const sourceHeight = sourceSize.height > 0 ? sourceSize.height : image.height;
  const isPortrait = sourceHeight > sourceWidth;
  const paragraphs = useMemo(() => {
    const result = (doc.content ?? [])
      .filter((node) => node.type === "paragraph")
      .map((node, index) => {
        const text = getNodeText(node);
        return {
          id: typeof node.attrs?.id === "string" ? node.attrs.id : "paragraph-" + index,
          node,
          text,
          direction: getTextDirection(text),
        };
      })
      .filter((paragraph) => paragraph.text.trim().length > 0);

    return result;
  }, [doc]);
  const leftParagraphs = paragraphs.filter((paragraph) => paragraph.direction === "ltr");
  const rightParagraphs = paragraphs.filter((paragraph) => paragraph.direction === "rtl");

  useEffect(() => {
    const updateViewport = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  useEffect(() => {
    rootRef.current?.focus();
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      } else if (event.key === "ArrowLeft" && activeIndex > 0) {
        event.preventDefault();
        event.stopPropagation();
        onPrevious();
      } else if (event.key === "ArrowRight" && activeIndex >= 0 && activeIndex < lockedImages.length - 1) {
        event.preventDefault();
        event.stopPropagation();
        onNext();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [activeIndex, lockedImages.length, onClose, onNext, onPrevious]);

  const maxWidth = viewport.width * (isPortrait ? 0.38 : 0.70);
  const maxHeight = viewport.height * (isPortrait ? 0.78 : 0.72);
  const scale = Math.min(maxWidth / sourceWidth, maxHeight / sourceHeight);
  const mediaStyle: CSSProperties = {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
  };

  const previousArrowStyle: CSSProperties = {
    top: viewport.height / 2,
    left: Math.max(8, (viewport.width - mediaStyle.width) / 2 - 66),
  };
  const nextArrowStyle: CSSProperties = {
    top: viewport.height / 2,
    left: Math.min(viewport.width - 56, (viewport.width + mediaStyle.width) / 2 + 18),
  };

  const landscapeCopy = image.caption?.trim() ? (
    <div className="locked-image-focus__landscape-copy" aria-label="Image caption">
      <p
        className="locked-image-focus__image-caption"
        dir={getTextDirection(image.caption)}
        data-text-direction={getTextDirection(image.caption)}
      >
        {image.caption}
      </p>
    </div>
  ) : null;

  return createPortal(
    <div
      ref={rootRef}
      className="locked-image-focus"
      data-layout={isPortrait ? "portrait" : "landscape"}
      role="dialog"
      aria-modal="true"
      aria-label="Expanded locked image"
      tabIndex={-1}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button
        type="button"
        className="locked-image-focus__close"
        aria-label="Close expanded image"
        onClick={onClose}
      >
        ×
      </button>

      <button
        type="button"
        className="locked-image-focus__arrow locked-image-focus__arrow--previous"
        style={previousArrowStyle}
        aria-label="Previous locked image"
        disabled={activeIndex <= 0}
        onClick={onPrevious}
      >
        <span aria-hidden="true">‹</span>
      </button>
      <button
        type="button"
        className="locked-image-focus__arrow locked-image-focus__arrow--next"
        style={nextArrowStyle}
        aria-label="Next locked image"
        disabled={activeIndex < 0 || activeIndex >= lockedImages.length - 1}
        onClick={onNext}
      >
        <span aria-hidden="true">›</span>
      </button>

      {isPortrait ? (
        <div className="locked-image-focus__portrait-layout">
          <div className="locked-image-focus__column locked-image-focus__column--ltr" dir="ltr">
            {leftParagraphs.map((paragraph) => (
              <FocusParagraphView key={paragraph.id} paragraph={paragraph} />
            ))}
          </div>

          <figure className="locked-image-focus__figure" style={mediaStyle}>
            <img src={image.src} alt={image.alt} draggable={false} />
          </figure>

          <div className="locked-image-focus__column locked-image-focus__column--rtl" dir="rtl">
            {rightParagraphs.map((paragraph) => (
              <FocusParagraphView key={paragraph.id} paragraph={paragraph} />
            ))}
          </div>
        </div>
      ) : (
        <div className="locked-image-focus__landscape-layout">
          <figure className="locked-image-focus__figure" style={mediaStyle}>
            <img src={image.src} alt={image.alt} draggable={false} />
          </figure>
          {landscapeCopy}
        </div>
      )}
    </div>,
    document.body,
  );
}

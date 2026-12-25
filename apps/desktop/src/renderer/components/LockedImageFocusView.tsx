import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { NotePageImage } from "@kos/domain";

type TextDirection = "ltr" | "rtl";

interface LockedImageFocusViewProps {
  image: NotePageImage;
  images: readonly NotePageImage[];
  sourceSize: { width: number; height: number };
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSelectImage: (imageId: string) => void;
  showFilmstrip?: boolean;
  viewerLabel?: string;
  filmstripLabel?: string;
}

const RTL_CHAR = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u;
const LETTER_CHAR = /\p{Letter}/u;

export function getTextDirection(text: string): TextDirection {
  for (const character of text) {
    if (!LETTER_CHAR.test(character)) continue;
    return RTL_CHAR.test(character) ? "rtl" : "ltr";
  }
  return "ltr";
}

export function LockedImageFocusView({
  image,
  images,
  sourceSize,
  onClose,
  onPrevious,
  onNext,
  onSelectImage,
  showFilmstrip = true,
  viewerLabel = "Article image viewer",
  filmstripLabel = "Article images",
}: LockedImageFocusViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const activeThumbnailRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const [unavailableImageIds, setUnavailableImageIds] = useState<ReadonlySet<string>>(() => new Set());
  const markImageUnavailable = (imageId: string) => {
    setUnavailableImageIds((current) => {
      if (current.has(imageId)) return current;
      const next = new Set(current);
      next.add(imageId);
      return next;
    });
  };
  const markImageAvailable = (imageId: string) => {
    setUnavailableImageIds((current) => {
      if (!current.has(imageId)) return current;
      const next = new Set(current);
      next.delete(imageId);
      return next;
    });
  };
  const activeIndex = images.findIndex((item) => item.id === image.id);
  const sourceWidth = sourceSize.width > 0 ? sourceSize.width : image.width;
  const sourceHeight = sourceSize.height > 0 ? sourceSize.height : image.height;
  const isQuarterTurn = image.rotation === 90 || image.rotation === 270;
  const displayWidth = isQuarterTurn ? sourceHeight : sourceWidth;
  const displayHeight = isQuarterTurn ? sourceWidth : sourceHeight;
  const isPortrait = displayHeight > displayWidth;
  const caption = image.caption?.trim() ?? "";
  const captionDirection = getTextDirection(caption);

  useEffect(() => {
    returnFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    rootRef.current?.focus();

    return () => {
      const target = returnFocusRef.current;
      if (target?.isConnected) target.focus();
      returnFocusRef.current = null;
    };
  }, []);

  useEffect(() => {
    const updateViewport = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  useEffect(() => {
    activeThumbnailRef.current?.scrollIntoView({
      block: "nearest",
      inline: "center",
      behavior: "smooth",
    });
  }, [image.id]);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      } else if (event.key === "Tab") {
        const focusable = Array.from(
          rootRef.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
          ) ?? [],
        ).filter((element) => element.getClientRects().length > 0);
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (!first || !last) {
          event.preventDefault();
          rootRef.current?.focus();
        } else if (event.shiftKey && (active === first || active === rootRef.current)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      } else if (event.key === "ArrowLeft" && activeIndex > 0) {
        event.preventDefault();
        event.stopPropagation();
        onPrevious();
      } else if (event.key === "ArrowRight" && activeIndex >= 0 && activeIndex < images.length - 1) {
        event.preventDefault();
        event.stopPropagation();
        onNext();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [activeIndex, images.length, onClose, onNext, onPrevious]);

  const maxWidth = viewport.width * (isPortrait ? 0.38 : 0.70);
  const maxHeight = viewport.height * (isPortrait ? 0.66 : 0.62);
  const scale = Math.min(maxWidth / displayWidth, maxHeight / displayHeight);
  const mediaWidth = Math.max(1, Math.round(displayWidth * scale));
  const mediaHeight = Math.max(1, Math.round(displayHeight * scale));
  const mediaStyle: CSSProperties = {
    width: mediaWidth,
    height: mediaHeight,
  };
  const imageStyle: CSSProperties = {
    width: isQuarterTurn ? mediaHeight : mediaWidth,
    height: isQuarterTurn ? mediaWidth : mediaHeight,
    transform: `rotate(${image.rotation ?? 0}deg) scaleX(${image.flipX ? -1 : 1}) scaleY(${image.flipY ? -1 : 1})`,
  };

  const previousArrowStyle: CSSProperties = {
    top: viewport.height / 2,
    left: Math.max(8, (viewport.width - mediaWidth) / 2 - 66),
  };
  const nextArrowStyle: CSSProperties = {
    top: viewport.height / 2,
    left: Math.min(viewport.width - 56, (viewport.width + mediaWidth) / 2 + 18),
  };

  const captionElement = caption ? (
    <p
      className="locked-image-focus__image-caption"
      dir={captionDirection}
      data-text-direction={captionDirection}
    >
      {caption}
    </p>
  ) : null;

  const imageUnavailable = unavailableImageIds.has(image.id);
  const viewerImage = (
    <>
      <img
        src={image.src}
        alt={image.alt}
        draggable={false}
        style={{ ...imageStyle, visibility: imageUnavailable ? "hidden" : "visible" }}
        onError={() => markImageUnavailable(image.id)}
        onLoad={() => markImageAvailable(image.id)}
      />
      {imageUnavailable && (
        <div className="locked-image-focus__unavailable" role="img" aria-label={`Image unavailable: ${image.alt || "untitled image"}`}>
          <span className="locked-image-focus__unavailable-icon" aria-hidden="true">×</span>
          <span>Image unavailable</span>
        </div>
      )}
    </>
  );

  const landscapeCopy = captionElement ? (
    <div className="locked-image-focus__landscape-copy" aria-label="Image caption">
      {captionElement}
    </div>
  ) : null;

  return createPortal(
    <div
      ref={rootRef}
      className={showFilmstrip ? "locked-image-focus" : "locked-image-focus locked-image-focus--no-filmstrip"}
      data-layout={isPortrait ? "portrait" : "landscape"}
      role="dialog"
      aria-modal="true"
      aria-label={viewerLabel}
      tabIndex={-1}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button
        type="button"
        className="locked-image-focus__close"
        aria-label="Close image viewer"
        onClick={onClose}
      >
        ×
      </button>

      <button
        type="button"
        className="locked-image-focus__arrow locked-image-focus__arrow--previous"
        style={previousArrowStyle}
        aria-label="Previous image"
        disabled={activeIndex <= 0}
        onClick={onPrevious}
      >
        <span aria-hidden="true">‹</span>
      </button>
      <button
        type="button"
        className="locked-image-focus__arrow locked-image-focus__arrow--next"
        style={nextArrowStyle}
        aria-label="Next image"
        disabled={activeIndex < 0 || activeIndex >= images.length - 1}
        onClick={onNext}
      >
        <span aria-hidden="true">›</span>
      </button>

      {isPortrait ? (
        <div className="locked-image-focus__portrait-layout">
          <div className="locked-image-focus__column locked-image-focus__column--ltr" dir="ltr">
            {captionDirection === "ltr" ? captionElement : null}
          </div>

          <figure className="locked-image-focus__figure" style={mediaStyle}>
            {viewerImage}
          </figure>

          <div className="locked-image-focus__column locked-image-focus__column--rtl" dir="rtl">
            {captionDirection === "rtl" ? captionElement : null}
          </div>
        </div>
      ) : (
        <div className="locked-image-focus__landscape-layout">
          <figure className="locked-image-focus__figure" style={mediaStyle}>
            {viewerImage}
          </figure>
          {landscapeCopy}
        </div>
      )}

      {showFilmstrip && (
        <div
          className="locked-image-focus__filmstrip"
          data-scrollbar="custom"
          role="toolbar"
          aria-label={filmstripLabel}
          dir="ltr"
        >
          {images.map((item, index) => (
            <button
              key={item.id}
              ref={item.id === image.id ? activeThumbnailRef : undefined}
              type="button"
              className="locked-image-focus__thumbnail"
              aria-label={`Image ${index + 1} of ${images.length}: ${item.alt || "Article image"}${unavailableImageIds.has(item.id) ? ", unavailable" : ""}`}
              aria-current={item.id === image.id ? "true" : undefined}
              onClick={() => onSelectImage(item.id)}
            >
              <img
                src={item.src}
                alt=""
                draggable={false}
                aria-hidden={unavailableImageIds.has(item.id)}
                style={{ visibility: unavailableImageIds.has(item.id) ? "hidden" : "visible" }}
                onError={() => markImageUnavailable(item.id)}
                onLoad={() => markImageAvailable(item.id)}
              />
              {unavailableImageIds.has(item.id) && (
                <span className="locked-image-focus__thumbnail-unavailable" aria-hidden="true">×</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}

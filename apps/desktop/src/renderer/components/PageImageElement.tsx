import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type WheelEvent } from "react";
import type { NotePageImage, NotePageImageCrop } from "@kos/domain";

type ResizeEdge = "top" | "right" | "bottom" | "left";
type DragKind = "move" | "crop" | ResizeEdge;

interface PointerOrigin {
  pointerId: number;
  kind: DragKind;
  clientX: number;
  clientY: number;
  image: NotePageImage;
}

interface PageImageElementProps {
  image: NotePageImage;
  selected: boolean;
  cropping: boolean;
  onSelect: () => void;
  onChange: (image: NotePageImage) => void;
  onCropToggle: () => void;
  onRemove: () => void;
}

const DEFAULT_CROP: NotePageImageCrop = { x: 50, y: 50, zoom: 1 };
const MIN_SIZE = 32;
const MAX_SIZE = 8192;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * A page image is an independent frame positioned in div.page. A normal drag
 * moves the frame; its four edge grips resize it proportionally. Double-click
 * enters crop mode, where dragging pans the image inside the unchanged frame.
 */
export function PageImageElement({
  image,
  selected,
  cropping,
  onSelect,
  onChange,
  onCropToggle,
  onRemove,
}: PageImageElementProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const pointerOrigin = useRef<PointerOrigin | null>(null);
  const [dragging, setDragging] = useState(false);
  const crop = image.crop ?? DEFAULT_CROP;

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    const edge = target.closest<HTMLElement>("[data-resize]")?.dataset.resize as ResizeEdge | undefined;
    const kind: DragKind = cropping ? "crop" : edge ?? "move";

    event.preventDefault();
    event.stopPropagation();
    onSelect();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerOrigin.current = {
      pointerId: event.pointerId,
      kind,
      clientX: event.clientX,
      clientY: event.clientY,
      image: { ...image, crop: { ...crop } },
    };
    setDragging(true);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const origin = pointerOrigin.current;
    if (!origin || origin.pointerId !== event.pointerId) return;

    const dx = event.clientX - origin.clientX;
    const dy = event.clientY - origin.clientY;
    const original = origin.image;

    if (origin.kind === "move") {
      onChange({ ...original, x: original.x + dx, y: original.y + dy });
      return;
    }

    if (origin.kind === "crop") {
      const initialCrop = original.crop ?? DEFAULT_CROP;
      onChange({
        ...original,
        crop: {
          ...initialCrop,
          x: clamp(initialCrop.x - (dx / Math.max(1, original.width)) * 50, 0, 100),
          y: clamp(initialCrop.y - (dy / Math.max(1, original.height)) * 50, 0, 100),
        },
      });
      return;
    }

    let scale = origin.kind === "top"
      ? 1 - dy / original.height
      : origin.kind === "bottom"
        ? 1 + dy / original.height
        : origin.kind === "left"
          ? 1 - dx / original.width
          : 1 + dx / original.width;
    const minScale = Math.max(MIN_SIZE / original.width, MIN_SIZE / original.height);
    const maxScale = Math.min(MAX_SIZE / original.width, MAX_SIZE / original.height);
    scale = clamp(scale, minScale, maxScale);

    const width = Math.round(original.width * scale);
    const height = Math.round(original.height * scale);
    let x = original.x;
    let y = original.y;

    if (origin.kind === "left") x += original.width - width;
    if (origin.kind === "top") y += original.height - height;
    if (origin.kind === "top" || origin.kind === "bottom") x += (original.width - width) / 2;
    if (origin.kind === "left" || origin.kind === "right") y += (original.height - height) / 2;

    onChange({ ...original, x, y, width, height });
  };

  const finishPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (pointerOrigin.current?.pointerId !== event.pointerId) return;
    pointerOrigin.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("[data-resize]")) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect();
    onCropToggle();
  };

  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (!cropping) return;
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.1 : -0.1;
    onChange({
      ...image,
      crop: { ...crop, zoom: Math.round(clamp(crop.zoom + delta, 1, 3) * 100) / 100 },
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && cropping) {
      event.preventDefault();
      event.stopPropagation();
      onCropToggle();
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      event.stopPropagation();
      onRemove();
    } else if (cropping && event.key.startsWith("Arrow")) {
      const step = event.shiftKey ? 5 : 1;
      const next = { ...crop };
      if (event.key === "ArrowLeft") next.x = clamp(next.x - step, 0, 100);
      if (event.key === "ArrowRight") next.x = clamp(next.x + step, 0, 100);
      if (event.key === "ArrowUp") next.y = clamp(next.y - step, 0, 100);
      if (event.key === "ArrowDown") next.y = clamp(next.y + step, 0, 100);
      onChange({ ...image, crop: next });
      event.preventDefault();
    } else if (cropping && (event.key === "+" || event.key === "=" || event.key === "-")) {
      const delta = event.key === "-" ? -0.1 : 0.1;
      onChange({
        ...image,
        crop: { ...crop, zoom: Math.round(clamp(crop.zoom + delta, 1, 3) * 100) / 100 },
      });
      event.preventDefault();
    }
  };

  return (
    <div
      ref={rootRef}
      className={[
        "page-image",
        selected ? "page-image--selected" : "",
        cropping ? "page-image--cropping" : "",
        dragging ? "page-image--dragging" : "",
      ].filter(Boolean).join(" ")}
      style={{
        left: image.x,
        top: image.y,
        width: image.width,
        height: image.height,
        zIndex: selected ? 8 : 3,
      }}
      role="group"
      aria-label={image.alt || "Page image"}
      aria-roledescription="movable image"
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      onLostPointerCapture={() => { pointerOrigin.current = null; setDragging(false); }}
      onDoubleClick={handleDoubleClick}
      onWheel={handleWheel}
      onKeyDown={handleKeyDown}
      onClick={(event) => { event.stopPropagation(); onSelect(); }}
    >
      <img
        className="page-image__content"
        src={image.src}
        alt={image.alt}
        draggable={false}
        style={{
          objectPosition: crop.x + "% " + crop.y + "%",
          transform: "scale(" + crop.zoom + ")",
        }}
      />
      {selected && cropping && <span className="page-image__guides" aria-hidden="true" />}
      {selected && !cropping && (
        <>
          <button type="button" className="page-image__handle page-image__handle--top" data-resize="top" aria-label="Resize image from top" tabIndex={-1} />
          <button type="button" className="page-image__handle page-image__handle--right" data-resize="right" aria-label="Resize image from right" tabIndex={-1} />
          <button type="button" className="page-image__handle page-image__handle--bottom" data-resize="bottom" aria-label="Resize image from bottom" tabIndex={-1} />
          <button type="button" className="page-image__handle page-image__handle--left" data-resize="left" aria-label="Resize image from left" tabIndex={-1} />
        </>
      )}
    </div>
  );
}

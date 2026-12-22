import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import {
  NOTE_BANNER_MAX_HORIZONTAL_HEIGHT,
  NOTE_BANNER_MAX_VERTICAL_WIDTH,
  NOTE_BANNER_MIN_HORIZONTAL_HEIGHT,
  NOTE_BANNER_MIN_VERTICAL_WIDTH,
  type NotePageImage,
  type NotePageImageCrop,
} from "@kos/domain";
import { createPortal } from "react-dom";
import { calculatePageImageBounds, type PageImageBounds } from "./page-image-bounds";
import type { PageImageLayerAction } from "./page-image-layers";
import { calculateCropImageLayout, calculateCropPanLimits, normalizeImageCrop } from "./page-image-crop";

type ResizeHandle =
  | "top" | "right" | "bottom" | "left"
  | "top-left" | "top-right" | "bottom-right" | "bottom-left";
type DragKind = "move" | "crop" | "locked" | ResizeHandle
  | "banner-horizontal" | "banner-vertical-left" | "banner-vertical-right";

interface PointerOrigin {
  pointerId: number;
  kind: DragKind;
  clientX: number;
  clientY: number;
  image: NotePageImage;
  panX: number;
  panY: number;
  bounds: PageImageBounds | null;
  moveNotified: boolean;
}

interface PageImageElementProps {
  image: NotePageImage;
  selected: boolean;
  multiSelected?: boolean;
  cropping: boolean;
  layerIndex: number;
  layerCount: number;
  layerUnitIndex?: number;
  layerUnitCount?: number;
  layerUnitLocked?: boolean;
  canPaste: boolean;
  onSelect: () => void;
  onChange: (image: NotePageImage) => void;
  onCropToggle: () => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onBannerAction: (banner: NotePageImage["banner"] | null) => void;
  onLayerAction: (action: PageImageLayerAction) => void;
  onCopy: () => void;
  onPaste: () => void;
  onMoveStart?: (imageId: string) => void;
  onMovePosition?: (imageId: string, clientX: number, clientY: number) => void;
  onMoveEnd?: (imageId: string, clientX: number, clientY: number) => void;
  onMoveCancel?: (imageId: string) => void;
}

const DEFAULT_CROP: NotePageImageCrop = { x: 50, y: 50, zoom: 1 };
const MIN_SIZE = 32;
const MAX_SIZE = 8192;
const MIN_CROP_ZOOM = 1.2;
const MAX_CROP_ZOOM = 3;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function getImageBounds(element: HTMLElement, image: NotePageImage): PageImageBounds {
  const page = element.closest<HTMLElement>(".page");
  const main = element.closest<HTMLElement>(".main");
  if (!page || !main) {
    return {
      minX: 0,
      maxX: Math.max(0, (page?.clientWidth ?? image.width) - image.width),
      minY: 0,
      maxY: Math.max(0, (page?.clientHeight ?? image.height) - image.height),
      rightEdge: page?.clientWidth ?? image.width,
      bottomEdge: page?.clientHeight ?? image.height,
    };
  }

  const pageRect = page.getBoundingClientRect();
  const mainRect = main.getBoundingClientRect();
  return calculatePageImageBounds(image.width, image.height, {
    pageLeft: pageRect.left,
    pageWidth: page.clientWidth,
    pageHeight: page.clientHeight,
    mainLeft: mainRect.left,
    mainClientLeft: main.clientLeft,
    mainClientWidth: main.clientWidth,
  });
}


/**
 * A free page image is an independent frame positioned in div.page. Dragging
 * moves it; side handles resize one axis and corner handles resize proportionally.
 * Snapped banners use fixed frames with one permitted resize edge. Double-click
 * enters crop mode and pans image content without moving the frame.
 */
export function PageImageElement({
  image,
  selected,
  multiSelected = false,
  cropping,
  layerIndex,
  layerCount,
  layerUnitIndex = layerIndex,
  layerUnitCount = layerCount,
  layerUnitLocked = Boolean(image.locked),
  canPaste,
  onSelect,
  onChange,
  onCropToggle,
  onRemove,
  onDuplicate,
  onBannerAction,
  onLayerAction,
  onCopy,
  onPaste,
  onMoveStart,
  onMovePosition,
  onMoveEnd,
  onMoveCancel,
}: PageImageElementProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const pointerOrigin = useRef<PointerOrigin | null>(null);
  const [dragging, setDragging] = useState(false);
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const [contextMenu, setContextMenu] = useState<{ left: number; top: number } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const crop = normalizeImageCrop(image.crop ?? DEFAULT_CROP);
  const isLocked = Boolean(image.locked || layerUnitLocked);
  const frameWidth = frameSize.width || image.width;
  const frameHeight = frameSize.height || image.height;

  useEffect(() => {
    const element = rootRef.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      setFrameSize((current) =>
        Math.abs(current.width - rect.width) < 0.5 && Math.abs(current.height - rect.height) < 0.5
          ? current
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    const resizeHandle = target.closest<HTMLElement>("[data-resize]")?.dataset.resize as ResizeHandle | undefined;
    const bannerResizeTarget = target.closest<HTMLElement>("[data-banner-resize]");
    const bannerResize = bannerResizeTarget?.dataset.bannerResize;
    const kind: DragKind = isLocked
      ? "locked"
      : cropping
        ? "crop"
        : image.banner
          ? bannerResize === "horizontal"
            ? "banner-horizontal"
            : bannerResize === "vertical-left"
              ? "banner-vertical-left"
              : bannerResize === "vertical-right"
                ? "banner-vertical-right"
                : "locked"
          : resizeHandle ?? "move";

    event.preventDefault();
    event.stopPropagation();
    onSelect();
    if (bannerResizeTarget) bannerResizeTarget.focus();
    else event.currentTarget.focus();
    if (kind === "locked") return;

    const startImage: NotePageImage = { ...image, crop: { ...crop } };
    let pan = { x: 0, y: 0 };

    if (kind === "crop") {
      const source = event.currentTarget.querySelector('img');
      const naturalWidth = source?.naturalWidth || naturalSize.width || image.width;
      const naturalHeight = source?.naturalHeight || naturalSize.height || image.height;
      pan = calculateCropPanLimits(frameWidth, frameHeight, naturalWidth, naturalHeight, crop.zoom);

      // A frame with no overflow cannot be panned without exposing empty space.
      // Add a little headroom on entry to crop dragging, so both axes can move.
      if (pan.x < 1 || pan.y < 1) {
        const zoom = Math.max(crop.zoom, MIN_CROP_ZOOM);
        startImage.crop = { ...crop, zoom };
        pan = calculateCropPanLimits(frameWidth, frameHeight, naturalWidth, naturalHeight, zoom);
        onChange(startImage);
      }
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    pointerOrigin.current = {
      pointerId: event.pointerId,
      kind,
      clientX: event.clientX,
      clientY: event.clientY,
      image: startImage,
      panX: pan.x,
      panY: pan.y,
      bounds: kind === "crop" || kind.startsWith("banner-") ? null : getImageBounds(event.currentTarget, startImage),
      moveNotified: false,
    };
    setDragging(true);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const origin = pointerOrigin.current;
    if (!origin || origin.pointerId !== event.pointerId) return;

    const dx = event.clientX - origin.clientX;
    const dy = event.clientY - origin.clientY;
    const original = origin.image;

    if (origin.kind === "banner-horizontal") {
      const max = Math.max(
        NOTE_BANNER_MIN_HORIZONTAL_HEIGHT,
        Math.min(NOTE_BANNER_MAX_HORIZONTAL_HEIGHT, window.innerHeight - 120),
      );
      const height = Math.round(clamp(
        original.height + dy,
        NOTE_BANNER_MIN_HORIZONTAL_HEIGHT,
        max,
      ));
      onChange({ ...original, height });
      return;
    }

    if (origin.kind === "banner-vertical-left" || origin.kind === "banner-vertical-right") {
      const pointerDelta = origin.kind === "banner-vertical-right" ? -dx : dx;
      const max = Math.max(
        NOTE_BANNER_MIN_VERTICAL_WIDTH,
        Math.min(NOTE_BANNER_MAX_VERTICAL_WIDTH, window.innerWidth - 560),
      );
      const width = Math.round(clamp(
        original.width + pointerDelta,
        NOTE_BANNER_MIN_VERTICAL_WIDTH,
        max,
      ));
      onChange({ ...original, width });
      return;
    }

    if (origin.kind === "locked") return;

    if (origin.kind === "move") {
      const bounds = origin.bounds ?? getImageBounds(event.currentTarget, original);
      onChange({
        ...original,
        x: clamp(original.x + dx, bounds.minX, bounds.maxX),
        y: clamp(original.y + dy, bounds.minY, bounds.maxY),
      });
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        if (!origin.moveNotified) {
          origin.moveNotified = true;
          onMoveStart?.(original.id);
        }
        onMovePosition?.(original.id, event.clientX, event.clientY);
      }
      return;
    }

    if (origin.kind === "crop") {
      const initialCrop = original.crop ?? DEFAULT_CROP;
      onChange({
        ...original,
        crop: {
          ...initialCrop,
          x: origin.panX > 0
            ? clamp(initialCrop.x - (dx * 50) / origin.panX, 0, 100)
            : initialCrop.x,
          y: origin.panY > 0
            ? clamp(initialCrop.y - (dy * 50) / origin.panY, 0, 100)
            : initialCrop.y,
        },
      });
      return;
    }

    const handle = origin.kind;
    const isCorner = handle.includes("-");
    const bounds = origin.bounds ?? getImageBounds(event.currentTarget, original);
    const pageRight = bounds.rightEdge;
    const pageBottom = bounds.bottomEdge;
    let width = original.width;
    let height = original.height;
    let x = original.x;
    let y = original.y;

    if (!isCorner) {
      if (handle === "right") {
        const maxWidth = Math.max(MIN_SIZE, Math.min(MAX_SIZE, pageRight - original.x));
        width = Math.round(clamp(original.width + dx, MIN_SIZE, maxWidth));
      } else if (handle === "left") {
        const fixedRight = original.x + original.width;
        x = clamp(original.x + dx, bounds.minX, fixedRight - MIN_SIZE);
        x = Math.max(x, fixedRight - MAX_SIZE);
        width = Math.round(fixedRight - x);
      } else if (handle === "bottom") {
        const maxHeight = Math.max(MIN_SIZE, Math.min(MAX_SIZE, pageBottom - original.y));
        height = Math.round(clamp(original.height + dy, MIN_SIZE, maxHeight));
      } else {
        const fixedBottom = original.y + original.height;
        y = clamp(original.y + dy, bounds.minY, fixedBottom - MIN_SIZE);
        y = Math.max(y, fixedBottom - MAX_SIZE);
        height = Math.round(fixedBottom - y);
      }
      onChange({ ...original, x, y, width, height });
      return;
    }

    const isLeft = handle.endsWith("left");
    const isTop = handle.startsWith("top");
    const signedX = isLeft ? -dx / original.width : dx / original.width;
    const signedY = isTop ? -dy / original.height : dy / original.height;
    const minScale = Math.max(MIN_SIZE / original.width, MIN_SIZE / original.height);
    const availableWidth = isLeft
      ? original.x + original.width - bounds.minX
      : pageRight - original.x;
    const availableHeight = isTop
      ? original.y + original.height - bounds.minY
      : pageBottom - original.y;
    const maxScale = Math.max(minScale, Math.min(
      MAX_SIZE / original.width,
      MAX_SIZE / original.height,
      availableWidth / original.width,
      availableHeight / original.height,
    ));
    const scale = clamp(1 + (signedX + signedY) / 2, minScale, maxScale);

    width = Math.round(original.width * scale);
    height = Math.round(original.height * scale);
    if (isLeft) x = original.x + original.width - width;
    if (isTop) y = original.y + original.height - height;

    onChange({ ...original, x, y, width, height });
  };

  const finishPointer = (event: PointerEvent<HTMLDivElement>) => {
    const origin = pointerOrigin.current;
    if (!origin || origin.pointerId !== event.pointerId) return;
    pointerOrigin.current = null;
    setDragging(false);
    const moved = Math.abs(event.clientX - origin.clientX) > 3 ||
      Math.abs(event.clientY - origin.clientY) > 3;
    if (origin.kind === "move" && origin.moveNotified) {
      if (moved) onMoveEnd?.(origin.image.id, event.clientX, event.clientY);
      else onMoveCancel?.(origin.image.id);
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const cancelPointer = (event: PointerEvent<HTMLDivElement>) => {
    const origin = pointerOrigin.current;
    if (!origin || origin.pointerId !== event.pointerId) return;
    pointerOrigin.current = null;
    setDragging(false);
    if (origin.kind === "move" && origin.moveNotified) onMoveCancel?.(origin.image.id);
    else if (origin.kind.startsWith("banner-")) onChange(origin.image);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (isLocked || (event.target as HTMLElement).closest("[data-resize], [data-banner-resize]")) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect();
    onCropToggle();
  };


  const handleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onSelect();

    setContextMenu({ left: event.clientX, top: event.clientY });
  };

  useLayoutEffect(() => {
    if (!contextMenu) return;
    const rect = contextMenuRef.current?.getBoundingClientRect();
    if (!rect) return;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = document.documentElement.clientHeight;
    const left = clamp(contextMenu.left, 8, Math.max(8, viewportWidth - rect.width - 8));
    const top = clamp(contextMenu.top, 8, Math.max(8, viewportHeight - rect.height - 8));
    if (Math.abs(left - contextMenu.left) > 0.5 || Math.abs(top - contextMenu.top) > 0.5) {
      setContextMenu({ left, top });
    }
  }, [contextMenu]);

  useEffect(() => {
    if (!contextMenu) return;

    const dismiss = () => setContextMenu(null);
    const handleOutsidePointerDown = (event: globalThis.PointerEvent) => {
      if (!contextMenuRef.current?.contains(event.target as Node)) dismiss();
    };
    const handleMenuKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss();
        rootRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handleOutsidePointerDown);
    document.addEventListener("keydown", handleMenuKeyDown);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    contextMenuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
      ?.focus();

    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
      document.removeEventListener("keydown", handleMenuKeyDown);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [contextMenu]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
      event.preventDefault();
      event.stopPropagation();
      onDuplicate();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
      event.preventDefault();
      event.stopPropagation();
      onCopy();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") {
      event.preventDefault();
      event.stopPropagation();
      if (canPaste) onPaste();
    } else if (event.key === "Escape" && cropping) {
      event.preventDefault();
      event.stopPropagation();
      onCropToggle();
    } else if ((event.key === "Delete" || event.key === "Backspace") && !isLocked) {
      event.preventDefault();
      event.stopPropagation();
      onRemove();
    } else if (!isLocked && image.banner && (event.target as HTMLElement).closest("[data-banner-resize]")) {
      const resizeKind = (event.target as HTMLElement).closest<HTMLElement>("[data-banner-resize]")?.dataset.bannerResize;
      if (resizeKind !== "horizontal" && resizeKind !== "vertical-left" && resizeKind !== "vertical-right") return;
      const step = event.shiftKey ? 32 : 8;
      const isHorizontal = resizeKind === "horizontal";
      let size = isHorizontal ? image.height : image.width;
      const min = isHorizontal ? NOTE_BANNER_MIN_HORIZONTAL_HEIGHT : NOTE_BANNER_MIN_VERTICAL_WIDTH;
      const max = isHorizontal
        ? Math.max(min, Math.min(NOTE_BANNER_MAX_HORIZONTAL_HEIGHT, window.innerHeight - 120))
        : Math.max(NOTE_BANNER_MIN_VERTICAL_WIDTH, Math.min(NOTE_BANNER_MAX_VERTICAL_WIDTH, window.innerWidth - 560));
      if (event.key === "Home") size = min;
      else if (event.key === "End") size = max;
      else if (isHorizontal && event.key === "ArrowDown") size += step;
      else if (isHorizontal && event.key === "ArrowUp") size -= step;
      else if (resizeKind === "vertical-left" && event.key === "ArrowRight") size += step;
      else if (resizeKind === "vertical-left" && event.key === "ArrowLeft") size -= step;
      else if (resizeKind === "vertical-right" && event.key === "ArrowLeft") size += step;
      else if (resizeKind === "vertical-right" && event.key === "ArrowRight") size -= step;
      else return;
      event.preventDefault();
      const bounded = Math.round(clamp(size, min, max));
      onChange(isHorizontal ? { ...image, height: bounded } : { ...image, width: bounded });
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
        crop: { ...crop, zoom: Math.round(clamp(crop.zoom + delta, 1, MAX_CROP_ZOOM) * 100) / 100 },
      });
      event.preventDefault();
    }
  };

  useEffect(() => {
    const element = rootRef.current;
    if (!element || !cropping) return;

    const handleNativeWheel = (event: globalThis.WheelEvent) => {
      // Crop zoom owns the wheel while the guide frame is active. Prevent the
      // event before it reaches .main so one gesture cannot zoom and scroll.
      event.preventDefault();
      event.stopPropagation();

      const delta = event.deltaY < 0 ? 0.1 : -0.1;
      const nextZoom = Math.round(clamp(crop.zoom + delta, 1, MAX_CROP_ZOOM) * 100) / 100;
      const source = element.querySelector('img');
      const naturalWidth = source?.naturalWidth || naturalSize.width || image.width;
      const naturalHeight = source?.naturalHeight || naturalSize.height || image.height;
      const previousPan = calculateCropPanLimits(frameWidth, frameHeight, naturalWidth, naturalHeight, crop.zoom);
      const nextPan = calculateCropPanLimits(frameWidth, frameHeight, naturalWidth, naturalHeight, nextZoom);
      const preservePan = (value: number, previous: number, next: number) =>
        previous > 0 ? 50 + ((value - 50) * previous) / Math.max(next, 1) : 50;
      onChange({
        ...image,
        crop: {
          ...crop,
          x: clamp(preservePan(crop.x, previousPan.x, nextPan.x), 0, 100),
          y: clamp(preservePan(crop.y, previousPan.y, nextPan.y), 0, 100),
          zoom: nextZoom,
        },
      });
    };

    element.addEventListener("wheel", handleNativeWheel, {
      capture: true,
      passive: false,
    });

    return () => {
      element.removeEventListener("wheel", handleNativeWheel, true);
    };
  }, [cropping, image, crop, onChange, naturalSize, frameSize]);

  const sourceWidth = naturalSize.width || image.width;
  const sourceHeight = naturalSize.height || image.height;
  const imageLayout = calculateCropImageLayout(
    frameWidth, frameHeight, sourceWidth, sourceHeight, crop,
  );
  const imageStyle = {
    position: 'absolute' as const,
    width: imageLayout.width,
    height: imageLayout.height,
    left: imageLayout.left,
    top: imageLayout.top,
    maxWidth: 'none',
    maxHeight: 'none',
    objectFit: 'fill' as const,
    transform: 'none',
  };

  return (
    <>
    <div
      ref={rootRef}
      className={[
        "page-image",
        image.banner?.layout === "horizontal" ? "page-image--banner-horizontal" : "",
        image.banner?.layout === "vertical" ? "page-image--banner-vertical" : "",
        image.banner?.layout === "vertical" && image.banner.side === "right" ? "page-image--banner-right" : "",
        selected ? "page-image--selected" : "",
        multiSelected ? "page-image--multi-selected" : "",
        image.hidden ? "page-image--hidden" : "",
        isLocked ? "page-image--locked" : "",
        cropping ? "page-image--cropping" : "",
        dragging ? "page-image--dragging" : "",
      ].filter(Boolean).join(" ")}
      style={image.banner
        ? image.banner.layout === "horizontal"
          ? { width: "100%", height: image.height, zIndex: selected ? 8 : 0 }
          : { width: image.width, height: "auto", zIndex: selected ? 8 : 0 }
        : {
            left: image.x,
            top: image.y,
            width: image.width,
            height: image.height,
            zIndex: layerIndex + 2,
          }}
      role="group"
      data-image-id={image.id}
      aria-label={image.alt || "Page image"}
      aria-roledescription={image.banner ? "fixed banner image" : "movable image"}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={cancelPointer}
      onLostPointerCapture={() => {
        const origin = pointerOrigin.current;
        pointerOrigin.current = null;
        setDragging(false);
        if (origin?.kind === "move" && origin.moveNotified) onMoveCancel?.(origin.image.id);
        else if (origin?.kind.startsWith("banner-")) onChange(origin.image);
      }}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
      onKeyDown={handleKeyDown}
      onClick={(event) => { event.stopPropagation(); onSelect(); }}
    >
      <img
        className="page-image__content"
        src={image.src}
        alt={image.alt}
        draggable={false}
        onLoad={(event) => {
          const target = event.currentTarget;
          if (target.naturalWidth > 0 && target.naturalHeight > 0) {
            setNaturalSize({ width: target.naturalWidth, height: target.naturalHeight });
          }
        }}
        style={imageStyle}
      />
      {selected && cropping && <span className="page-image__guides" aria-hidden="true" />}
      {selected && !cropping && !isLocked && image.banner?.layout === "horizontal" && (
        <div
          className="page-image__banner-resize page-image__banner-resize--horizontal"
          data-banner-resize="horizontal"
          role="separator"
          aria-label="Resize horizontal banner height"
          aria-orientation="horizontal"
          tabIndex={0}
        />
      )}
      {selected && !cropping && !isLocked && image.banner?.layout === "vertical" && (
        <div
          className={[
            "page-image__banner-resize",
            "page-image__banner-resize--vertical",
            image.banner.side === "right" ? "page-image__banner-resize--right" : "page-image__banner-resize--left",
          ].join(" ")}
          data-banner-resize={image.banner.side === "right" ? "vertical-right" : "vertical-left"}
          role="separator"
          aria-label="Resize vertical banner width"
          aria-orientation="vertical"
          tabIndex={0}
        />
      )}
      {selected && !cropping && !image.banner && !isLocked && (
        <>
          <button type="button" className="page-image__handle page-image__handle--top" data-resize="top" aria-label="Resize image height from top" tabIndex={-1} />
          <button type="button" className="page-image__handle page-image__handle--right" data-resize="right" aria-label="Resize image width from right" tabIndex={-1} />
          <button type="button" className="page-image__handle page-image__handle--bottom" data-resize="bottom" aria-label="Resize image height from bottom" tabIndex={-1} />
          <button type="button" className="page-image__handle page-image__handle--left" data-resize="left" aria-label="Resize image width from left" tabIndex={-1} />
          <button type="button" className="page-image__corner page-image__corner--top-left" data-resize="top-left" aria-label="Resize image proportionally from top left" tabIndex={-1} />
          <button type="button" className="page-image__corner page-image__corner--top-right" data-resize="top-right" aria-label="Resize image proportionally from top right" tabIndex={-1} />
          <button type="button" className="page-image__corner page-image__corner--bottom-right" data-resize="bottom-right" aria-label="Resize image proportionally from bottom right" tabIndex={-1} />
          <button type="button" className="page-image__corner page-image__corner--bottom-left" data-resize="bottom-left" aria-label="Resize image proportionally from bottom left" tabIndex={-1} />
        </>
      )}
    </div>
      {contextMenu && createPortal(
        <div
          ref={contextMenuRef}
          className="page-image-context-menu"
          role="menu"
          aria-label="Image actions"
          style={{ left: contextMenu.left, top: contextMenu.top }}
          onContextMenu={(event) => event.preventDefault()}
          onKeyDown={(event) => {
            const items = Array.from(
              contextMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
            );
            const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
            let nextIndex = currentIndex;
            if (event.key === "ArrowDown") nextIndex = (currentIndex + 1 + items.length) % items.length;
            else if (event.key === "ArrowUp") nextIndex = (currentIndex - 1 + items.length) % items.length;
            else if (event.key === "Home") nextIndex = 0;
            else if (event.key === "End") nextIndex = items.length - 1;
            else if (event.key === "Escape") {
              event.preventDefault();
              setContextMenu(null);
              rootRef.current?.focus();
              return;
            } else {
              return;
            }
            event.preventDefault();
            items[nextIndex]?.focus();
          }}
        >
          <div className="page-image-context-menu__heading" aria-hidden="true">IMAGE</div>
          <button
            type="button"
            role="menuitem"
            disabled={Boolean(isLocked)}
            onClick={() => {
              setContextMenu(null);
              onCropToggle();
              rootRef.current?.focus();
            }}
          >
            {cropping ? "Exit crop mode" : "Edit crop"}
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={Boolean(isLocked) || (crop.x === 50 && crop.y === 50 && crop.zoom === 1)}
            onClick={() => {
              setContextMenu(null);
              onChange({ ...image, crop: DEFAULT_CROP });
              rootRef.current?.focus();
            }}
          >
            Reset crop
          </button>
          <button
            type="button"
            role="menuitem"
            aria-keyshortcuts="Control+D Meta+D"
            onClick={() => {
              setContextMenu(null);
              onDuplicate();
              rootRef.current?.focus();
            }}
          >
            Duplicate image
            <span className="page-image-context-menu__shortcut">Ctrl / ⌘ + D</span>
          </button>

          <div className="page-image-context-menu__separator" role="separator" />
          <div className="page-image-context-menu__heading" aria-hidden="true">CLIPBOARD</div>
          <button
            type="button"
            role="menuitem"
            aria-keyshortcuts="Control+C Meta+C"
            onClick={() => {
              setContextMenu(null);
              onCopy();
              rootRef.current?.focus();
            }}
          >
            Copy image
            <span className="page-image-context-menu__shortcut">Ctrl / ⌘ + C</span>
          </button>
          <button
            type="button"
            role="menuitem"
            aria-keyshortcuts="Control+V Meta+V"
            disabled={!canPaste}
            onClick={() => {
              setContextMenu(null);
              onPaste();
              rootRef.current?.focus();
            }}
          >
            Paste image
            <span className="page-image-context-menu__shortcut">Ctrl / ⌘ + V</span>
          </button>

          {!image.banner && (
            <>
              <div className="page-image-context-menu__separator" role="separator" />
              <div className="page-image-context-menu__heading" aria-hidden="true">ARRANGE</div>
              <button
                type="button"
                role="menuitem"
                disabled={layerUnitIndex >= layerUnitCount - 1 || layerUnitLocked}
                onClick={() => {
                  setContextMenu(null);
                  onLayerAction("bring-to-front");
                  rootRef.current?.focus();
                }}
              >
                Bring to Front
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={layerUnitIndex >= layerUnitCount - 1 || isLocked}
                onClick={() => {
                  setContextMenu(null);
                  onLayerAction("bring-forward");
                  rootRef.current?.focus();
                }}
              >
                Bring Forward
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={layerUnitIndex <= 0 || layerUnitLocked}
                onClick={() => {
                  setContextMenu(null);
                  onLayerAction("send-backward");
                  rootRef.current?.focus();
                }}
              >
                Send Backward
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={layerUnitIndex <= 0 || isLocked}
                onClick={() => {
                  setContextMenu(null);
                  onLayerAction("send-to-back");
                  rootRef.current?.focus();
                }}
              >
                Send to Back
              </button>
            </>
          )}

          <div className="page-image-context-menu__separator" role="separator" />
          <div className="page-image-context-menu__heading" aria-hidden="true">LAYOUT</div>
          {image.banner?.layout !== "horizontal" && (
            <button
              type="button"
              role="menuitem"
              disabled={Boolean(isLocked)}
              onClick={() => {
                setContextMenu(null);
                onBannerAction({ layout: "horizontal" });
                rootRef.current?.focus();
              }}
            >
              Set as horizontal banner
            </button>
          )}
          {!(image.banner?.layout === "vertical" && image.banner.side !== "right") && (
            <button
              type="button"
              role="menuitem"
              disabled={Boolean(isLocked)}
              onClick={() => {
                setContextMenu(null);
                onBannerAction({ layout: "vertical", side: "left" });
                rootRef.current?.focus();
              }}
            >
              Set as vertical banner (left)
            </button>
          )}
          {!(image.banner?.layout === "vertical" && image.banner.side === "right") && (
            <button
              type="button"
              role="menuitem"
              disabled={Boolean(isLocked)}
              onClick={() => {
                setContextMenu(null);
                onBannerAction({ layout: "vertical", side: "right" });
                rootRef.current?.focus();
              }}
            >
              Set as vertical banner (right)
            </button>
          )}
          {image.banner && (
            <button
              type="button"
              role="menuitem"
              disabled={Boolean(isLocked)}
              onClick={() => {
                setContextMenu(null);
                onBannerAction(null);
                rootRef.current?.focus();
              }}
            >
              Restore as movable image
            </button>
          )}

          <div className="page-image-context-menu__separator" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="page-image-context-menu__danger"
            disabled={Boolean(isLocked)}
            onClick={() => {
              setContextMenu(null);
              onRemove();
            }}
          >
            Remove image
            <span className="page-image-context-menu__shortcut">Delete</span>
          </button>
        </div>,
        document.body,
      )}
    </>
  );
}

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import {
  ChevronRight, ClipboardPaste, Copy, Crop, FlipHorizontal, FlipVertical,
  Image as ImageIcon, Lock, Move, PanelLeft, PanelRight, PinOff, RectangleHorizontal,
  RectangleVertical, RefreshCw, RotateCcw, RotateCw, Trash2, Type, Unlock, ZoomIn, ZoomOut,
} from "lucide-react";
import { Glyph } from "./Glyph";
import {
  NOTE_BANNER_MAX_HORIZONTAL_HEIGHT,
  NOTE_BANNER_MAX_VERTICAL_WIDTH,
  NOTE_BANNER_MIN_HORIZONTAL_HEIGHT,
  NOTE_BANNER_MIN_VERTICAL_WIDTH,
  MAX_NOTE_PAGE_IMAGE_CAPTION_LENGTH,
  type NotePageImage,
  type NotePageImageCrop,
} from "@kos/domain";
import { createPortal } from "react-dom";
import { calculatePageImageBounds, clampPageImageX, type PageImageBounds } from "./page-image-bounds.js";
import { calculateCropImageLayout, calculateCropPanLimits, normalizeImageCrop } from "./page-image-crop";
import { getMaxPageImageBorderRadius, normalizePageImageBorderRadius } from "./page-image-radius";

type ResizeHandle =
  | "top" | "right" | "bottom" | "left"
  | "top-left" | "top-right" | "bottom-right" | "bottom-left";
type RadiusHandle = "top-left" | "top-right" | "bottom-right" | "bottom-left";
const RADIUS_PROPERTY: Record<RadiusHandle, "topLeft" | "topRight" | "bottomRight" | "bottomLeft"> = {
  "top-left": "topLeft",
  "top-right": "topRight",
  "bottom-right": "bottomRight",
  "bottom-left": "bottomLeft",
};
type DragKind = "move" | "crop" | "locked" | ResizeHandle | `radius-${RadiusHandle}`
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
  cropping: boolean;
  canPaste: boolean;
  onSelect: () => void;
  onExpand: (sourceSize: { width: number; height: number }) => void;
  onNaturalSizeChange?: (sourceSize: { width: number; height: number }) => void;
  onChange: (image: NotePageImage) => void;
  onCropToggle: () => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onReplace: (file: File) => void;
  onBannerAction: (banner: NotePageImage["banner"] | null) => void;
  onMoveStart?: (imageId: string) => void;
  onMovePosition?: (imageId: string, clientX: number, clientY: number) => void;
  onMoveEnd?: (imageId: string, clientX: number, clientY: number) => void;
  onMoveCancel?: (imageId: string) => void;
}

const DEFAULT_CROP: NotePageImageCrop = { x: 50, y: 50, zoom: 1 };
const MIN_SIZE = 32;
const MAX_SIZE = 8192;
const MAX_CROP_ZOOM = 3;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function updateMenuIndicatorPosition(menu: HTMLElement, target: EventTarget | null) {
  const targetElement = target instanceof Element ? target : null;
  const item = targetElement?.closest<HTMLElement>('[role="menuitem"]:not(:disabled)');
  if (!item || item.closest('[role="menu"]') !== menu) return;

  const horizontal = menu.classList.contains("page-image-context-menu__submenu-panel--below") ||
    menu.classList.contains("page-image-context-menu__nested-panel--below");
  const menuRect = menu.getBoundingClientRect();
  const itemRect = item.getBoundingClientRect();
  const indicatorSize = 28;
  const center = horizontal
    ? itemRect.left + itemRect.width / 2 - menuRect.left - menu.clientLeft
    : itemRect.top + itemRect.height / 2 - menuRect.top - menu.clientTop;
  const extent = horizontal ? menu.clientWidth : menu.clientHeight;
  const position = clamp(center - indicatorSize / 2, 4, Math.max(4, extent - indicatorSize - 4));

  menu.style.setProperty(
    horizontal ? "--menu-indicator-x" : "--menu-indicator-y",
    position.toFixed(2) + "px",
  );
}

/** Matches the submenu panel's CSS min-width. */
const SUBMENU_MIN_WIDTH = 224;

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
 * A page image is an independent frame positioned in div.page. A normal drag
 * moves the frame. The four side handles resize only their own axis; the four
 * corner handles resize proportionally. Double-click enters crop mode, where
 * dragging pans the image inside the unchanged frame.
 */
export function PageImageElement({
  image,
  selected,
  cropping,
  canPaste,
  onSelect,
  onExpand,
  onNaturalSizeChange,
  onChange,
  onCropToggle,
  onRemove,
  onDuplicate,
  onCopy,
  onPaste,
  onReplace,
  onBannerAction,
  onMoveStart,
  onMovePosition,
  onMoveEnd,
  onMoveCancel,
}: PageImageElementProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const pointerOrigin = useRef<PointerOrigin | null>(null);
  const radiusPointerCleanup = useRef<(() => void) | null>(null);
  const [dragging, setDragging] = useState(false);
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const [failedImageSource, setFailedImageSource] = useState<string | null>(null);
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const [renderedX, setRenderedX] = useState(image.x);
  const [contextMenu, setContextMenu] = useState<{ left: number; top: number } | null>(null);
  const [coverSubmenuOpen, setCoverSubmenuOpen] = useState(false);
  const [coverSubmenuPlacement, setCoverSubmenuPlacement] = useState<"right" | "left" | "below">("right");
  // Known as soon as the menu opens, so its guide does not jump sides later.
  const [menuOpensLeft, setMenuOpensLeft] = useState(false);
  const [verticalSubmenuOpen, setVerticalSubmenuOpen] = useState(false);
  const [verticalSubmenuPlacement, setVerticalSubmenuPlacement] = useState<"right" | "left" | "below">("right");
  const [captionEditorOpen, setCaptionEditorOpen] = useState(false);
  const [captionDraft, setCaptionDraft] = useState(image.caption ?? "");
  const [accessibilityAnnouncement, setAccessibilityAnnouncement] = useState("");
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const captionInputRef = useRef<HTMLTextAreaElement>(null);
  const coverSubmenuRef = useRef<HTMLDivElement>(null);
  const verticalSubmenuRef = useRef<HTMLDivElement>(null);
  const verticalSubmenuTriggerRef = useRef<HTMLButtonElement>(null);
  const focusCoverSubmenuOnOpen = useRef(false);
  const focusVerticalSubmenuOnOpen = useRef(false);
  const menuTypeaheadRef = useRef({ query: "", timestamp: 0 });
  const crop = normalizeImageCrop(image.crop ?? DEFAULT_CROP);
  const frameWidth = frameSize.width || image.width;
  const frameHeight = frameSize.height || image.height;
  const cornerRadii = normalizePageImageBorderRadius(image.borderRadius, image.width, image.height);
  const maximumCornerRadius = getMaxPageImageBorderRadius(image.width, image.height);
  const borderRadiusCss = `${cornerRadii.topLeft}px ${cornerRadii.topRight}px ${cornerRadii.bottomRight}px ${cornerRadii.bottomLeft}px`;

  useEffect(() => () => {
    radiusPointerCleanup.current?.();
    radiusPointerCleanup.current = null;
  }, []);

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

  // Keep the frame visible when the reading column becomes narrower than the
  // stored page coordinates. This is a render-only clamp: image.x remains the
  // original value and is restored automatically when the column widens.
  useLayoutEffect(() => {
    const element = rootRef.current;
    if (!element || image.banner) {
      setRenderedX(image.x);
      return;
    }

    const page = element.closest<HTMLElement>(".page");
    const main = element.closest<HTMLElement>(".main");
    const measure = () => {
      const bounds = getImageBounds(element, image);
      const nextX = clampPageImageX(image.x, bounds);
      setRenderedX((current) =>
        Math.abs(current - nextX) < 0.5 ? current : nextX,
      );
    };

    measure();
    const observer = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(measure);
    if (page) observer?.observe(page);
    if (main) observer?.observe(main);
    window.addEventListener("resize", measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [image.x, image.width, image.banner]);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    const resizeHandle = target.closest<HTMLElement>("[data-resize]")?.dataset.resize as ResizeHandle | undefined;
    const radiusTarget = target.closest<HTMLElement>("[data-radius]");
    const radiusHandle = radiusTarget?.dataset.radius as RadiusHandle | undefined;
    const bannerResizeTarget = target.closest<HTMLElement>("[data-banner-resize]");
    const bannerResize = bannerResizeTarget?.dataset.bannerResize;
    const kind: DragKind = image.locked
      ? "locked"
      : radiusHandle
        ? `radius-${radiusHandle}`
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
    else if (radiusTarget) radiusTarget.focus();
    else event.currentTarget.focus();
    if (kind === "locked") return;

    const bounds = kind === "crop" || kind.startsWith("banner-") || kind.startsWith("radius-")
      ? null
      : getImageBounds(event.currentTarget, image);
    const startImage: NotePageImage = {
      ...image,
      x: bounds ? clampPageImageX(image.x, bounds) : image.x,
      crop: { ...crop },
    };
    let pan = { x: 0, y: 0 };

    if (kind === "crop") {
      const source = event.currentTarget.querySelector('img');
      const naturalWidth = source?.naturalWidth || naturalSize.width || image.width;
      const naturalHeight = source?.naturalHeight || naturalSize.height || image.height;
      pan = calculateCropPanLimits(frameWidth, frameHeight, naturalWidth, naturalHeight, crop.zoom);
    }

    pointerOrigin.current = {
      pointerId: event.pointerId,
      kind,
      clientX: event.clientX,
      clientY: event.clientY,
      image: startImage,
      panX: pan.x,
      panY: pan.y,
      bounds,
      moveNotified: false,
    };
    setDragging(true);

    if (kind.startsWith("radius-")) {
      // Radius drags track on window rather than relying on pointer capture
      // across a nested button and its image-frame parent.
      const pointerId = event.pointerId;
      const onMove = (pointerEvent: globalThis.PointerEvent) => {
        const origin = pointerOrigin.current;
        if (!origin || origin.pointerId !== pointerId || !origin.kind.startsWith("radius-")) return;
        const corner = origin.kind.slice("radius-".length) as RadiusHandle;
        const property = RADIUS_PROPERTY[corner];
        const radii = normalizePageImageBorderRadius(origin.image.borderRadius, origin.image.width, origin.image.height);
        const dx = pointerEvent.clientX - origin.clientX;
        const dy = pointerEvent.clientY - origin.clientY;
        const inwardX = corner.endsWith("left") ? dx : -dx;
        const inwardY = corner.startsWith("top") ? dy : -dy;
        const nextRadius = Math.round(clamp(
          radii[property] + (inwardX + inwardY) / 2,
          0,
          getMaxPageImageBorderRadius(origin.image.width, origin.image.height),
        ));
        onChange({ ...origin.image, borderRadius: { ...radii, [property]: nextRadius } });
      };
      const cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        if (radiusPointerCleanup.current === cleanup) radiusPointerCleanup.current = null;
      };
      const onUp = (pointerEvent: globalThis.PointerEvent) => {
        if (pointerEvent.pointerId !== pointerId) return;
        cleanup();
        pointerOrigin.current = null;
        setDragging(false);
      };
      const onCancel = (pointerEvent: globalThis.PointerEvent) => {
        if (pointerEvent.pointerId !== pointerId) return;
        const origin = pointerOrigin.current;
        cleanup();
        pointerOrigin.current = null;
        setDragging(false);
        if (origin) onChange(origin.image);
      };
      radiusPointerCleanup.current?.();
      radiusPointerCleanup.current = cleanup;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
    } else {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const origin = pointerOrigin.current;
    if (!origin || origin.pointerId !== event.pointerId) return;

    const dx = event.clientX - origin.clientX;
    const dy = event.clientY - origin.clientY;
    let original = origin.image;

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
      if (Math.abs(dx) <= 3 && Math.abs(dy) <= 3) return;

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

    if (origin.kind.startsWith("radius-")) return;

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
    else if (origin.kind.startsWith("banner-") || origin.kind.startsWith("radius-")) onChange(origin.image);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (image.locked || (event.target as HTMLElement).closest("[data-resize], [data-radius], [data-banner-resize]")) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onSelect();
    onCropToggle();
  };


  const openContextMenuAt = (left: number, top: number) => {
    setCoverSubmenuOpen(false);
    setCoverSubmenuPlacement("right");
    setVerticalSubmenuOpen(false);
    setVerticalSubmenuPlacement("right");
    menuTypeaheadRef.current = { query: "", timestamp: 0 };
    setCaptionEditorOpen(false);
    setCaptionDraft(image.caption ?? "");
    setContextMenu({ left, top });
  };

  const focusSelectedImage = () => {
    window.requestAnimationFrame(() => {
      const selectedImage = document.querySelector<HTMLElement>(".page-image--selected");
      (selectedImage ?? rootRef.current)?.focus();
    });
  };

  const handleContextMenu = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onSelect();
    openContextMenuAt(event.clientX, event.clientY);
  };

  const saveCaption = () => {
    const caption = captionDraft.trim();
    onChange({
      ...image,
      caption: caption ? caption.slice(0, MAX_NOTE_PAGE_IMAGE_CAPTION_LENGTH) : undefined,
    });
    setCaptionEditorOpen(false);
    setCoverSubmenuOpen(false);
    setContextMenu(null);
    rootRef.current?.focus();
  };

  const cancelCaptionEdit = () => {
    setCaptionDraft(image.caption ?? "");
    setCaptionEditorOpen(false);
    rootRef.current?.focus();
  };

  useLayoutEffect(() => {
    if (!contextMenu) return;
    const menuRect = contextMenuRef.current?.getBoundingClientRect();
    if (!menuRect) return;

    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = document.documentElement.clientHeight;
    const submenuRect = coverSubmenuOpen
      ? coverSubmenuRef.current?.getBoundingClientRect()
      : undefined;
    const submenuWidth = submenuRect?.width ?? 0;
    const submenuHeight = submenuRect?.height ?? 0;
    let placement: "right" | "left" | "below" = "right";

    if (coverSubmenuOpen && submenuRect) {
      const availableRight = viewportWidth - menuRect.right - 8;
      const availableLeft = menuRect.left - 8;
      const combinedWidth = menuRect.width + submenuWidth - 4;

      if (coverSubmenuPlacement === "below") {
        placement = "below";
      } else if (viewportWidth <= 640 || combinedWidth > viewportWidth - 16) {
        placement = "below";
      } else if (availableRight >= submenuWidth - 4) {
        placement = "right";
      } else if (availableLeft >= submenuWidth - 4) {
        placement = "left";
      } else {
        placement = "below";
      }

      if (placement !== coverSubmenuPlacement) {
        setCoverSubmenuPlacement(placement);
        return;
      }
    }

    let minLeft = 8;
    let maxLeft = Math.max(8, viewportWidth - menuRect.width - 8);
    if (coverSubmenuOpen && placement === "right") {
      maxLeft = Math.max(8, maxLeft - submenuWidth + 4);
    } else if (coverSubmenuOpen && placement === "left") {
      minLeft = Math.max(8, submenuWidth - 4);
    }

    const left = clamp(contextMenu.left, minLeft, maxLeft);
    const submenuReach = SUBMENU_MIN_WIDTH - 4;
    setMenuOpensLeft(
      viewportWidth > 640 &&
      viewportWidth - left - menuRect.width - 8 < submenuReach &&
      left - 8 >= submenuReach,
    );
    let minTop = 8;
    let maxTop = Math.max(8, viewportHeight - menuRect.height - 8);

    if (coverSubmenuOpen && submenuRect && placement !== "below") {
      const submenuOffsetTop = submenuRect.top - menuRect.top;
      minTop = Math.max(minTop, 8 - submenuOffsetTop);
      maxTop = Math.min(maxTop, viewportHeight - 8 - submenuOffsetTop - submenuHeight);
      if (maxTop < minTop) {
        setCoverSubmenuPlacement("below");
        return;
      }
    }

    const top = clamp(contextMenu.top, minTop, Math.max(minTop, maxTop));
    if (Math.abs(left - contextMenu.left) > 0.5 || Math.abs(top - contextMenu.top) > 0.5) {
      setContextMenu({ left, top });
    }
  }, [contextMenu, coverSubmenuOpen, coverSubmenuPlacement, captionEditorOpen]);

  useLayoutEffect(() => {
    if (!coverSubmenuOpen || !verticalSubmenuOpen) return;
    const triggerRect = verticalSubmenuTriggerRef.current?.getBoundingClientRect();
    const submenuRect = verticalSubmenuRef.current?.getBoundingClientRect();
    if (!triggerRect || !submenuRect) return;

    const viewportWidth = document.documentElement.clientWidth;
    const availableRight = viewportWidth - triggerRect.right + 4;
    const availableLeft = triggerRect.left + 4;
    const submenuWidth = submenuRect.width;
    let placement: "right" | "left" | "below" = "right";

    if (verticalSubmenuPlacement === "below") placement = "below";
    else if (viewportWidth <= 640) placement = "below";
    // Keep the cascade going the way its parent opened; turn back only if it must.
    else if (coverSubmenuPlacement === "left" && availableLeft >= submenuWidth) placement = "left";
    else if (availableRight >= submenuWidth) placement = "right";
    else if (availableLeft >= submenuWidth) placement = "left";
    else placement = "below";

    if (placement !== verticalSubmenuPlacement) {
      setVerticalSubmenuPlacement(placement);
    }
  }, [
    coverSubmenuOpen,
    verticalSubmenuOpen,
    verticalSubmenuPlacement,
    coverSubmenuPlacement,
    contextMenu,
  ]);

  useLayoutEffect(() => {
    if (captionEditorOpen) captionInputRef.current?.focus();
  }, [captionEditorOpen]);

  useLayoutEffect(() => {
    if (!coverSubmenuOpen || !focusCoverSubmenuOnOpen.current) return;
    focusCoverSubmenuOnOpen.current = false;
    coverSubmenuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
      ?.focus();
  }, [coverSubmenuOpen]);

  useLayoutEffect(() => {
    if (!verticalSubmenuOpen || !focusVerticalSubmenuOnOpen.current) return;
    focusVerticalSubmenuOnOpen.current = false;
    verticalSubmenuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
      ?.focus();
  }, [verticalSubmenuOpen]);

  useEffect(() => {
    if (!contextMenu) return;

    const dismiss = () => {
      setContextMenu(null);
      setCoverSubmenuOpen(false);
      setVerticalSubmenuOpen(false);
      setCaptionEditorOpen(false);
    };
    const handleOutsidePointerDown = (event: globalThis.PointerEvent) => {
      if (!contextMenuRef.current?.contains(event.target as Node)) dismiss();
    };
    const handleMenuKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !contextMenuRef.current?.contains(event.target as Node)) {
        event.preventDefault();
        dismiss();
        // Focus may already be on the image when the menu portal closes. Make
        // selection explicit instead of relying on a focus event that may not fire.
        onSelect();
        rootRef.current?.focus();
      }
    };
    const handleScroll = (event: Event) => {
      const menu = contextMenuRef.current;
      const target = event.target;
      // The menu is a scroll container on short viewports. Its own scroll must
      // not dismiss it; scrolling the note or any other ancestor still should.
      if (menu && target instanceof Node && menu.contains(target)) return;
      dismiss();
    };

    document.addEventListener("pointerdown", handleOutsidePointerDown);
    document.addEventListener("keydown", handleMenuKeyDown);
    window.addEventListener("resize", dismiss);
    contextMenuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
      ?.focus();

    // Opening the menu can itself cause a scroll (for example, focus may move
    // to the first menu item). Start observing on the next frame so that this
    // initial positioning/focus scroll cannot immediately close the menu.
    const scrollListenerFrame = window.requestAnimationFrame(() => {
      window.addEventListener("scroll", handleScroll, true);
    });

    return () => {
      window.cancelAnimationFrame(scrollListenerFrame);
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
      document.removeEventListener("keydown", handleMenuKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [contextMenu, onSelect]);

  const openImageViewer = () => {
    const source = rootRef.current?.querySelector<HTMLImageElement>("img");
    onSelect();
    rootRef.current?.focus();
    onExpand({
      width: source?.naturalWidth || naturalSize.width || image.width,
      height: source?.naturalHeight || naturalSize.height || image.height,
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const isShortcut = event.ctrlKey || event.metaKey;

    if (isShortcut && event.key.toLowerCase() === "d") {
      event.preventDefault();
      event.stopPropagation();
      onDuplicate();
      return;
    }
    if (isShortcut && event.key.toLowerCase() === "c") {
      event.preventDefault();
      event.stopPropagation();
      onCopy();
      return;
    }
    if (isShortcut && event.key.toLowerCase() === "v") {
      event.preventDefault();
      event.stopPropagation();
      if (canPaste) onPaste();
      return;
    }

    if (
      target === rootRef.current &&
      (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
    ) {
      event.preventDefault();
      event.stopPropagation();
      onSelect();
      const bounds = rootRef.current?.getBoundingClientRect();
      openContextMenuAt(
        Math.round(bounds?.left ?? 8),
        Math.round(bounds ? bounds.bottom + 4 : 8),
      );
      return;
    }

    if (target === rootRef.current && (event.key === "Enter" || event.key === " ")) {
      if (image.locked) {
        event.preventDefault();
        event.stopPropagation();
        openImageViewer();
      }
      return;
    }

    const radiusHandle = target.closest<HTMLElement>("[data-radius]")?.dataset.radius as RadiusHandle | undefined;
    if (radiusHandle && !image.locked) {
      const radii = normalizePageImageBorderRadius(image.borderRadius, image.width, image.height);
      const property = RADIUS_PROPERTY[radiusHandle];
      const step = event.shiftKey ? 32 : 8;
      let nextRadius = radii[property];
      if (event.key === "Home") nextRadius = 0;
      else if (event.key === "End") nextRadius = getMaxPageImageBorderRadius(image.width, image.height);
      else if (event.key === "ArrowRight" || event.key === "ArrowUp") nextRadius += step;
      else if (event.key === "ArrowLeft" || event.key === "ArrowDown") nextRadius -= step;
      else return;

      nextRadius = Math.round(clamp(nextRadius, 0, getMaxPageImageBorderRadius(image.width, image.height)));
      event.preventDefault();
      event.stopPropagation();
      onChange({ ...image, borderRadius: { ...radii, [property]: nextRadius } });
      setAccessibilityAnnouncement(`Image corner radius is ${nextRadius} pixels.`);
      return;
    }

    const resizeHandle = target.closest<HTMLElement>("[data-resize]")?.dataset.resize as ResizeHandle | undefined;
    if (resizeHandle && !image.locked && !image.banner && !cropping) {
      const step = event.shiftKey ? 32 : 8;
      const bounds = rootRef.current ? getImageBounds(rootRef.current, image) : null;
      if (!bounds) return;

      const currentX = clampPageImageX(image.x, bounds);
      let next = { ...image, x: currentX };
      let handled = true;

      if (resizeHandle === "right" || resizeHandle === "left") {
        const direction = resizeHandle === "right"
          ? event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
          : event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        if (!direction) return;
        if (resizeHandle === "right") {
          const maxWidth = Math.max(MIN_SIZE, Math.min(MAX_SIZE, bounds.rightEdge - currentX));
          next.width = Math.round(clamp(image.width + direction * step, MIN_SIZE, maxWidth));
        } else {
          const fixedRight = currentX + image.width;
          const minX = Math.max(bounds.minX, fixedRight - MAX_SIZE);
          const maxX = fixedRight - MIN_SIZE;
          next.x = clamp(currentX + direction * step, minX, maxX);
          next.width = Math.round(fixedRight - next.x);
        }
      } else if (resizeHandle === "bottom" || resizeHandle === "top") {
        const direction = resizeHandle === "bottom"
          ? event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0
          : event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
        if (!direction) return;
        if (resizeHandle === "bottom") {
          const maxHeight = Math.max(MIN_SIZE, Math.min(MAX_SIZE, bounds.bottomEdge - image.y));
          next.height = Math.round(clamp(image.height + direction * step, MIN_SIZE, maxHeight));
        } else {
          const fixedBottom = image.y + image.height;
          const minY = Math.max(bounds.minY, fixedBottom - MAX_SIZE);
          const maxY = fixedBottom - MIN_SIZE;
          next.y = clamp(image.y + direction * step, minY, maxY);
          next.height = Math.round(fixedBottom - next.y);
        }
      } else {
        const growX = resizeHandle.endsWith("left") ? "ArrowLeft" : "ArrowRight";
        const shrinkX = growX === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
        const growY = resizeHandle.startsWith("top") ? "ArrowUp" : "ArrowDown";
        const shrinkY = growY === "ArrowUp" ? "ArrowDown" : "ArrowUp";
        const grows = event.key === growX || event.key === growY;
        const shrinks = event.key === shrinkX || event.key === shrinkY;
        if (!grows && !shrinks) return;

        const isLeft = resizeHandle.endsWith("left");
        const isTop = resizeHandle.startsWith("top");
        const availableWidth = isLeft
          ? currentX + image.width - bounds.minX
          : bounds.rightEdge - currentX;
        const availableHeight = isTop
          ? image.y + image.height - bounds.minY
          : bounds.bottomEdge - image.y;
        const minScale = Math.max(MIN_SIZE / image.width, MIN_SIZE / image.height);
        const maxScale = Math.max(minScale, Math.min(
          MAX_SIZE / image.width,
          MAX_SIZE / image.height,
          availableWidth / image.width,
          availableHeight / image.height,
        ));
        const scale = clamp(
          1 + (grows ? step : -step) / Math.max(image.width, image.height),
          minScale,
          maxScale,
        );
        next.width = Math.round(image.width * scale);
        next.height = Math.round(image.height * scale);
        if (isLeft) next.x = currentX + image.width - next.width;
        if (isTop) next.y = image.y + image.height - next.height;
        if (next.width === image.width && next.height === image.height) handled = false;
      }

      if (handled && (next.width !== image.width || next.height !== image.height || next.x !== image.x || next.y !== image.y)) {
        event.preventDefault();
        event.stopPropagation();
        onChange(next);
        setAccessibilityAnnouncement("Image resized to " + next.width + " by " + next.height + " pixels.");
      }
      return;
    }

    if (image.banner && target.closest("[data-banner-resize]")) {
      const resizeKind = target.closest<HTMLElement>("[data-banner-resize]")?.dataset.bannerResize;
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
      else if (isHorizontal && event.key === "ArrowUp") size += step;
      else if (isHorizontal && event.key === "ArrowDown") size -= step;
      else if (!isHorizontal && event.key === "ArrowRight") size += step;
      else if (!isHorizontal && event.key === "ArrowLeft") size -= step;
      else return;
      event.preventDefault();
      const bounded = Math.round(clamp(size, min, max));
      if (bounded !== (isHorizontal ? image.height : image.width)) {
        onChange(isHorizontal ? { ...image, height: bounded } : { ...image, width: bounded });
        setAccessibilityAnnouncement(
          isHorizontal
            ? "Horizontal banner height " + bounded + " pixels."
            : "Vertical banner width " + bounded + " pixels.",
        );
      }
      return;
    }

    if (cropping && event.key.startsWith("Arrow")) {
      const step = event.shiftKey ? 5 : 1;
      const next = { ...crop };
      if (event.key === "ArrowLeft") next.x = clamp(next.x - step, 0, 100);
      if (event.key === "ArrowRight") next.x = clamp(next.x + step, 0, 100);
      if (event.key === "ArrowUp") next.y = clamp(next.y - step, 0, 100);
      if (event.key === "ArrowDown") next.y = clamp(next.y + step, 0, 100);
      onChange({ ...image, crop: next });
      setAccessibilityAnnouncement("Crop position " + Math.round(next.x) + " percent horizontal and " + Math.round(next.y) + " percent vertical.");
      event.preventDefault();
      return;
    }

    if (cropping && (event.key === "+" || event.key === "=" || event.key === "-")) {
      const delta = event.key === "-" ? -0.1 : 0.1;
      const zoom = Math.round(clamp(crop.zoom + delta, 1, MAX_CROP_ZOOM) * 100) / 100;
      onChange({ ...image, crop: { ...crop, zoom } });
      setAccessibilityAnnouncement("Crop zoom " + Math.round(zoom * 100) + " percent.");
      event.preventDefault();
      return;
    }

    if (
      selected &&
      !image.locked &&
      !image.banner &&
      !cropping &&
      target === rootRef.current &&
      ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
    ) {
      const step = event.shiftKey ? 32 : 8;
      const bounds = rootRef.current ? getImageBounds(rootRef.current, image) : null;
      if (!bounds) return;
      const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
      const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
      const currentX = clampPageImageX(image.x, bounds);
      const x = clamp(currentX + dx, bounds.minX, bounds.maxX);
      const y = clamp(image.y + dy, bounds.minY, bounds.maxY);
      if (x !== image.x || y !== image.y) {
        event.preventDefault();
        onChange({ ...image, x, y });
        setAccessibilityAnnouncement("Image position " + Math.round(x) + ", " + Math.round(y) + " pixels.");
      }
      return;
    }

    if (event.key === "Escape" && cropping) {
      event.preventDefault();
      event.stopPropagation();
      // Exiting crop mode leaves the image active. Do not rely on a new focus
      // event here: the image may already own focus while its selection state
      // was cleared by a preceding menu interaction.
      onSelect();
      onCropToggle();
      return;
    }

    if ((event.key === "Delete" || event.key === "Backspace") && !image.locked) {
      event.preventDefault();
      event.stopPropagation();
      onRemove();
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

  const instructionsId = "page-image-instructions-" + image.id;
  const imageInstructions = image.locked
    ? "Press Enter or Space to open the article image viewer. Press Shift+F10 for image actions."
    : cropping
      ? "Drag the image to adjust its crop. Tab to a corner-radius handle and use arrow keys to adjust the selected corner."
      : image.banner
        ? "Use the resize control with arrow keys. Press Shift+F10 for image actions."
        : "Use arrow keys to move this image. Tab to a resize handle and use arrow keys to resize. Press Shift+F10 for image actions.";
  const describedBy = [
    instructionsId,
    !captionEditorOpen && image.caption?.trim() ? "page-image-caption-" + image.id : null,
  ].filter(Boolean).join(" ");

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
    transform: (image.rotation ?? 0) === 0 && !image.flipX && !image.flipY
      ? 'none'
      : `rotate(${image.rotation ?? 0}deg) scaleX(${image.flipX ? -1 : 1}) scaleY(${image.flipY ? -1 : 1})`,
  };

  const closeContextMenu = () => {
    setContextMenu(null);
    setCoverSubmenuOpen(false);
    setVerticalSubmenuOpen(false);
  };

  const applyImageEdit = (nextImage: NotePageImage) => {
    closeContextMenu();
    onChange(nextImage);
    rootRef.current?.focus();
  };

  const exitImageEdit = () => {
    closeContextMenu();
    onCropToggle();
    rootRef.current?.focus();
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
        image.locked ? "page-image--locked" : "",
        image.caption?.trim() || captionEditorOpen ? "page-image--has-caption" : "",
        captionEditorOpen ? "page-image--editing-caption" : "",
        selected ? "page-image--selected" : "",
        cropping ? "page-image--cropping" : "",
        dragging ? "page-image--dragging" : "",
      ].filter(Boolean).join(" ")}
      style={image.banner
        ? image.banner.layout === "horizontal"
          ? { width: "100%", height: image.height, zIndex: selected ? 8 : 0, borderRadius: borderRadiusCss }
          : { width: image.width, height: "auto", zIndex: selected ? 8 : 0, borderRadius: borderRadiusCss }
        : {
            left: renderedX,
            top: image.y,
            width: image.width,
            height: image.height,
            zIndex: selected ? 8 : 3,
            borderRadius: borderRadiusCss,
          }}
      role={image.locked ? "button" : "group"}
      data-image-id={image.id}
      data-stored-x={image.x}
      data-rendered-x={renderedX}
      aria-label={image.locked
        ? "Expand image: " + (image.alt || "Page image")
        : image.alt || "Page image"}
      aria-describedby={describedBy}
      aria-haspopup="menu"
      aria-expanded={Boolean(contextMenu)}
      aria-controls={contextMenu ? "page-image-menu-" + image.id : undefined}
      aria-keyshortcuts={image.locked
        ? "Enter Space Shift+F10"
        : image.banner
          ? "Delete Backspace Shift+F10"
          : "ArrowLeft ArrowRight ArrowUp ArrowDown Delete Backspace Control+D Meta+D Control+C Meta+C Control+V Meta+V Shift+F10"}
      aria-roledescription={image.locked
        ? image.banner ? "locked banner image" : "locked image"
        : image.banner ? "fixed banner image" : "movable image"}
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
        else if (origin?.kind.startsWith("banner-") || origin?.kind.startsWith("radius-")) onChange(origin.image);
      }}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
      onKeyDown={handleKeyDown}
      onFocus={(event) => {
        if (event.target === event.currentTarget && !selected) onSelect();
      }}
      onClick={(event) => {
        event.stopPropagation();
        const radiusTarget = (event.target as HTMLElement).closest<HTMLElement>("[data-radius]");
        if (radiusTarget) {
          radiusTarget.focus();
          onSelect();
          return;
        }
        event.currentTarget.focus();
        onSelect();
        if (image.locked) openImageViewer();
      }}
    >
      <input
        ref={replaceInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,.gif,.avif,image/png,image/jpeg,image/webp,image/gif,image/avif"
        data-image-replacement
        data-image-id={image.id}
        hidden
        tabIndex={-1}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) {
            onReplace(file);
            rootRef.current?.focus();
          }
        }}
      />
      <span id={instructionsId} className="visually-hidden">{imageInstructions}</span>
      <span className="page-image__announcer" role="status" aria-live="polite" aria-atomic="true">
        {accessibilityAnnouncement}
      </span>
      <div className="page-image__viewport">
        <img
          className="page-image__content"
          src={image.src}
          alt={image.alt}
          aria-hidden={failedImageSource === image.src}
          draggable={false}
          onError={() => setFailedImageSource(image.src)}
          onLoad={(event) => {
            if (failedImageSource === image.src) setFailedImageSource(null);
            const target = event.currentTarget;
            if (target.naturalWidth > 0 && target.naturalHeight > 0) {
              const sourceSize = { width: target.naturalWidth, height: target.naturalHeight };
              setNaturalSize(sourceSize);
              onNaturalSizeChange?.(sourceSize);
            }
          }}
          style={failedImageSource === image.src
            ? { ...imageStyle, visibility: "hidden" }
            : imageStyle}
        />
        {failedImageSource === image.src && (
          <div
            className="page-image__unavailable"
            role="img"
            aria-label={`Image unavailable: ${image.alt || "untitled image"}`}
          >
            <Glyph icon={ImageIcon} size={22} />
            <span>Image unavailable</span>
          </div>
        )}
        {selected && cropping && !image.locked && <span className="page-image__guides" aria-hidden="true" />}
      </div>
      {selected && cropping && !image.locked && (
        <>
          <button type="button" role="slider"
            className="page-image__radius-handle page-image__radius-handle--top-left"
            data-radius="top-left"
            style={{ top: cornerRadii.topLeft - 8, left: cornerRadii.topLeft - 8 }}
            aria-label="Top-left corner radius" aria-valuemin={0} aria-valuemax={maximumCornerRadius}
            aria-valuenow={cornerRadii.topLeft} aria-valuetext={Math.round(cornerRadii.topLeft) + " pixels"}
            aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home End" tabIndex={0}>
            <span className="page-image__radius-dot page-image__radius-dot--top-left" aria-hidden="true" />
          </button>
          <button type="button" role="slider"
            className="page-image__radius-handle page-image__radius-handle--top-right"
            data-radius="top-right"
            style={{ top: cornerRadii.topRight - 8, right: cornerRadii.topRight - 8 }}
            aria-label="Top-right corner radius" aria-valuemin={0} aria-valuemax={maximumCornerRadius}
            aria-valuenow={cornerRadii.topRight} aria-valuetext={Math.round(cornerRadii.topRight) + " pixels"}
            aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home End" tabIndex={0}>
            <span className="page-image__radius-dot page-image__radius-dot--top-right" aria-hidden="true" />
          </button>
          <button type="button" role="slider"
            className="page-image__radius-handle page-image__radius-handle--bottom-right"
            data-radius="bottom-right"
            style={{ right: cornerRadii.bottomRight - 8, bottom: cornerRadii.bottomRight - 8 }}
            aria-label="Bottom-right corner radius" aria-valuemin={0} aria-valuemax={maximumCornerRadius}
            aria-valuenow={cornerRadii.bottomRight} aria-valuetext={Math.round(cornerRadii.bottomRight) + " pixels"}
            aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home End" tabIndex={0}>
            <span className="page-image__radius-dot page-image__radius-dot--bottom-right" aria-hidden="true" />
          </button>
          <button type="button" role="slider"
            className="page-image__radius-handle page-image__radius-handle--bottom-left"
            data-radius="bottom-left"
            style={{ bottom: cornerRadii.bottomLeft - 8, left: cornerRadii.bottomLeft - 8 }}
            aria-label="Bottom-left corner radius" aria-valuemin={0} aria-valuemax={maximumCornerRadius}
            aria-valuenow={cornerRadii.bottomLeft} aria-valuetext={Math.round(cornerRadii.bottomLeft) + " pixels"}
            aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home End" tabIndex={0}>
            <span className="page-image__radius-dot page-image__radius-dot--bottom-left" aria-hidden="true" />
          </button>
        </>
      )}
      {selected && !cropping && !image.locked && image.banner?.layout === "horizontal" && (
        <div
          className="page-image__banner-resize page-image__banner-resize--horizontal"
          data-banner-resize="horizontal"
          role="slider"
          aria-label="Horizontal banner height"
          aria-orientation="vertical"
          aria-valuemin={NOTE_BANNER_MIN_HORIZONTAL_HEIGHT}
          aria-valuemax={Math.max(image.height, NOTE_BANNER_MIN_HORIZONTAL_HEIGHT, Math.min(NOTE_BANNER_MAX_HORIZONTAL_HEIGHT, window.innerHeight - 120))}
          aria-valuenow={image.height}
          aria-valuetext={image.height + " pixels"}
          aria-keyshortcuts="ArrowUp ArrowDown Home End"
          tabIndex={0}
        />
      )}
      {selected && !cropping && !image.locked && image.banner?.layout === "vertical" && (
        <div
          className={[
            "page-image__banner-resize",
            "page-image__banner-resize--vertical",
            image.banner.side === "right" ? "page-image__banner-resize--right" : "page-image__banner-resize--left",
          ].join(" ")}
          data-banner-resize={image.banner.side === "right" ? "vertical-right" : "vertical-left"}
          role="slider"
          aria-label="Vertical banner width"
          aria-orientation="horizontal"
          aria-valuemin={NOTE_BANNER_MIN_VERTICAL_WIDTH}
          aria-valuemax={Math.max(image.width, NOTE_BANNER_MIN_VERTICAL_WIDTH, Math.min(NOTE_BANNER_MAX_VERTICAL_WIDTH, window.innerWidth - 560))}
          aria-valuenow={image.width}
          aria-valuetext={image.width + " pixels"}
          aria-keyshortcuts="ArrowLeft ArrowRight Home End"
          tabIndex={0}
        />
      )}
      {selected && !cropping && !image.locked && !image.banner && (
        <>
          <button type="button" className="page-image__handle page-image__handle--top" data-resize="top" aria-label="Resize image height from top" tabIndex={0} aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" />
          <button type="button" className="page-image__handle page-image__handle--right" data-resize="right" aria-label="Resize image width from right" tabIndex={0} aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" />
          <button type="button" className="page-image__handle page-image__handle--bottom" data-resize="bottom" aria-label="Resize image height from bottom" tabIndex={0} aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" />
          <button type="button" className="page-image__handle page-image__handle--left" data-resize="left" aria-label="Resize image width from left" tabIndex={0} aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" />
          <button type="button" className="page-image__corner page-image__corner--top-left" data-resize="top-left" aria-label="Resize image proportionally from top left" tabIndex={0} aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" />
          <button type="button" className="page-image__corner page-image__corner--top-right" data-resize="top-right" aria-label="Resize image proportionally from top right" tabIndex={0} aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" />
          <button type="button" className="page-image__corner page-image__corner--bottom-right" data-resize="bottom-right" aria-label="Resize image proportionally from bottom right" tabIndex={0} aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" />
          <button type="button" className="page-image__corner page-image__corner--bottom-left" data-resize="bottom-left" aria-label="Resize image proportionally from bottom left" tabIndex={0} aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" />
        </>
      )}
    </div>
      {captionEditorOpen ? (
        <div
          className={[
            "page-image__caption-editor",
            image.banner?.layout === "horizontal"
              ? "page-image__caption-editor--banner-horizontal"
              : image.banner?.layout === "vertical"
                ? "page-image__caption-editor--banner-vertical" +
                  (image.banner.side === "right" ? " page-image__caption-editor--banner-right" : " page-image__caption-editor--banner-left")
                : "page-image__caption-editor--floating",
          ].join(" ")}
          style={image.banner?.layout === "vertical"
            ? { width: image.width }
            : image.banner?.layout === "horizontal"
              ? undefined
              : {
                  left: renderedX,
                  top: image.y + image.height + 8,
                  width: image.width,
                }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <label htmlFor={"page-image-caption-input-" + image.id}>Caption</label>
          <textarea
            ref={captionInputRef}
            id={"page-image-caption-input-" + image.id}
            aria-label="Image caption"
            dir="auto"
            rows={2}
            maxLength={MAX_NOTE_PAGE_IMAGE_CAPTION_LENGTH}
            value={captionDraft}
            placeholder="Write a caption..."
            onChange={(event) => setCaptionDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                cancelCaptionEdit();
              } else if (
                (event.ctrlKey || event.metaKey) &&
                event.key === "Enter"
              ) {
                event.preventDefault();
                saveCaption();
              }
            }}
          />
          <div className="page-image__caption-actions">
            <button type="button" onClick={cancelCaptionEdit}>Cancel</button>
            <button
              type="button"
              onClick={saveCaption}
              disabled={captionDraft.trim() === (image.caption ?? "").trim()}
            >
              Save caption
            </button>
          </div>
        </div>
      ) : image.caption?.trim() ? (
        <p
          id={"page-image-caption-" + image.id}
          dir="auto"
          className={[
            "page-image__caption",
            image.banner?.layout === "horizontal"
              ? "page-image__caption--banner-horizontal"
              : image.banner?.layout === "vertical"
                ? "page-image__caption--banner-vertical" +
                  (image.banner.side === "right" ? " page-image__caption--banner-right" : " page-image__caption--banner-left")
                : "page-image__caption--floating",
          ].join(" ")}
          style={image.banner?.layout === "vertical"
            ? { width: image.width }
            : image.banner?.layout === "horizontal"
              ? undefined
              : {
                  left: renderedX,
                  top: image.y + image.height + 8,
                  width: image.width,
                }}
          onClick={(event) => event.stopPropagation()}
          onContextMenu={handleContextMenu}
        >
          {image.caption}
        </p>
      ) : null}
      {contextMenu && createPortal(
        <div
          ref={contextMenuRef}
          id={"page-image-menu-" + image.id}
          className={"page-image-context-menu" + (coverSubmenuOpen ? " page-image-context-menu--submenu-open" : "") + ((coverSubmenuOpen ? coverSubmenuPlacement === "left" : menuOpensLeft) ? " page-image-context-menu--submenu-left" : "") + (verticalSubmenuOpen ? " page-image-context-menu--nested-open" : "")}
          role="menu"
          aria-label="Image actions"
          style={{ left: contextMenu.left, top: contextMenu.top }}
          onContextMenu={(event) => event.preventDefault()}
          onPointerMove={(event) => updateMenuIndicatorPosition(event.currentTarget, event.target)}
          onFocusCapture={(event) => updateMenuIndicatorPosition(event.currentTarget, event.target)}
          onKeyDown={(event) => {
            const rootMenu = contextMenuRef.current;
            if (!rootMenu) return;

            if ((event.target as HTMLElement).closest("button:not([role='menuitem'])")) return;

            if (event.key === "Tab") {
              event.preventDefault();
              const selector = [
                "a[href]",
                "button:not(:disabled)",
                "input:not(:disabled)",
                "textarea:not(:disabled)",
                "select:not(:disabled)",
                "[tabindex]:not([tabindex='-1'])",
              ].join(",");
              const focusable = Array.from(document.querySelectorAll<HTMLElement>(selector))
                .filter((element) =>
                  !contextMenuRef.current?.contains(element) &&
                  element.getClientRects().length > 0 &&
                  !element.hasAttribute("aria-hidden")
                );
              const originIndex = focusable.indexOf(rootRef.current as HTMLElement);
              const direction = event.shiftKey ? -1 : 1;
              const nextIndex = originIndex < 0
                ? (event.shiftKey ? focusable.length - 1 : 0)
                : (originIndex + direction + focusable.length) % focusable.length;
              setContextMenu(null);
              setCoverSubmenuOpen(false);
              setVerticalSubmenuOpen(false);
              focusable[nextIndex]?.focus();
              return;
            }

            const focusedItem = document.activeElement as HTMLButtonElement;
            const activeMenu = focusedItem.closest<HTMLElement>('[role="menu"]') ?? rootMenu;
            const items = Array.from(
              activeMenu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
            ).filter((item) =>
              item.closest('[role="menu"]') === activeMenu && item.getClientRects().length > 0
            );
            const currentIndex = items.indexOf(focusedItem);

            // Typeahead cycles through visible items in the currently active
            // menu, using a short timeout to distinguish successive searches.
            if (
              event.key.length === 1 &&
              event.key !== " " &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.altKey
            ) {
              const now = Date.now();
              const previous = menuTypeaheadRef.current;
              const typedKey = event.key.toLocaleLowerCase();
              const accumulated = now - previous.timestamp > 750
                ? typedKey
                : previous.query + typedKey;
              const query = /^(.)\1+$/.test(accumulated) ? typedKey : accumulated;
              menuTypeaheadRef.current = { query, timestamp: now };

              const orderedItems = currentIndex >= 0
                ? [...items.slice(currentIndex + 1), ...items.slice(0, currentIndex + 1)]
                : items;
              const match = orderedItems.find((item) =>
                (item.getAttribute("aria-label") ?? item.textContent ?? "")
                  .trim()
                  .toLocaleLowerCase()
                  .startsWith(query)
              );
              event.preventDefault();
              match?.focus();
              return;
            }

            if (
              event.key === "ArrowRight" &&
              focusedItem.classList.contains("page-image-context-menu__submenu-trigger")
            ) {
              event.preventDefault();
              if (focusedItem.classList.contains("page-image-context-menu__vertical-trigger")) {
                if (verticalSubmenuOpen) {
                  // The submenu may already be open from a pointer click.
                  // In that case state does not change, so the open effect
                  // cannot move focus for us.
                  verticalSubmenuRef.current
                    ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
                    ?.focus();
                } else {
                  focusVerticalSubmenuOnOpen.current = true;
                  setVerticalSubmenuOpen(true);
                }
              } else if (coverSubmenuOpen) {
                coverSubmenuRef.current
                  ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
                  ?.focus();
              } else {
                focusCoverSubmenuOnOpen.current = true;
                setCoverSubmenuOpen(true);
              }
              return;
            }

            if (event.key === "ArrowLeft" && activeMenu === verticalSubmenuRef.current) {
              event.preventDefault();
              setVerticalSubmenuOpen(false);
              verticalSubmenuTriggerRef.current?.focus();
              return;
            }

            if (event.key === "ArrowLeft" && activeMenu === coverSubmenuRef.current) {
              event.preventDefault();
              setVerticalSubmenuOpen(false);
              setCoverSubmenuOpen(false);
              rootMenu.querySelector<HTMLButtonElement>(".page-image-context-menu__submenu-trigger")?.focus();
              return;
            }

            if (event.key === "ArrowDown") {
              event.preventDefault();
              items[(currentIndex + 1 + items.length) % items.length]?.focus();
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              items[(currentIndex - 1 + items.length) % items.length]?.focus();
            } else if (event.key === "Home") {
              event.preventDefault();
              items[0]?.focus();
            } else if (event.key === "End") {
              event.preventDefault();
              items[items.length - 1]?.focus();
            } else if (event.key === "Escape") {
              event.preventDefault();
              // This menu is rendered in a portal but remains a React child of
              // the page image. Stop Escape here so the page-level shortcut
              // handler cannot clear the image selection after onSelect().
              event.stopPropagation();
              if (verticalSubmenuOpen) {
                setVerticalSubmenuOpen(false);
                verticalSubmenuTriggerRef.current?.focus();
              } else if (coverSubmenuOpen) {
                setCoverSubmenuOpen(false);
                rootMenu.querySelector<HTMLButtonElement>(".page-image-context-menu__submenu-trigger")?.focus();
              } else {
                setContextMenu(null);
                // Restoring focus to an already-focused image does not emit a
                // new focus event. Keep selection synchronized explicitly.
                onSelect();
                rootRef.current?.focus();
              }
            }
          }}
        >
          {cropping ? (
            <>
              <div className="page-image-context-menu__heading" aria-hidden="true">TRANSFORM</div>
              <button
                type="button"
                role="menuitem"
                onClick={() => applyImageEdit({
                  ...image,
                  rotation: (((image.rotation ?? 0) + 270) % 360) as 0 | 90 | 180 | 270,
                })}
              >
                <span className="page-image-context-menu__item-main">
                  <Glyph icon={RotateCcw} size={18} />
                  <span>Rotate left</span>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => applyImageEdit({
                  ...image,
                  rotation: (((image.rotation ?? 0) + 90) % 360) as 0 | 90 | 180 | 270,
                })}
              >
                <span className="page-image-context-menu__item-main">
                  <Glyph icon={RotateCw} size={18} />
                  <span>Rotate right</span>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                aria-pressed={Boolean(image.flipX)}
                onClick={() => applyImageEdit({ ...image, flipX: !image.flipX })}
              >
                <span className="page-image-context-menu__item-main">
                  <Glyph icon={FlipHorizontal} size={18} />
                  <span>Flip horizontal</span>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                aria-pressed={Boolean(image.flipY)}
                onClick={() => applyImageEdit({ ...image, flipY: !image.flipY })}
              >
                <span className="page-image-context-menu__item-main">
                  <Glyph icon={FlipVertical} size={18} />
                  <span>Flip vertical</span>
                </span>
              </button>

              <div className="page-image-context-menu__separator" role="separator" />
              <div className="page-image-context-menu__heading" aria-hidden="true">CROP</div>
              <button
                type="button"
                role="menuitem"
                aria-pressed="true"
                onClick={() => {
                  closeContextMenu();
                  rootRef.current?.focus();
                }}
              >
                <span className="page-image-context-menu__item-main">
                  <Glyph icon={Crop} size={18} />
                  <span>Crop</span>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => applyImageEdit({ ...image, crop: { ...DEFAULT_CROP } })}
              >
                <span className="page-image-context-menu__item-main">
                  <Glyph icon={RefreshCw} size={18} />
                  <span>Reset crop</span>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={crop.zoom >= MAX_CROP_ZOOM}
                onClick={() => applyImageEdit({
                  ...image,
                  crop: {
                    ...crop,
                    zoom: Math.min(MAX_CROP_ZOOM, Math.round((crop.zoom + 0.25) * 100) / 100),
                  },
                })}
              >
                <span className="page-image-context-menu__item-main">
                  <Glyph icon={ZoomIn} size={18} />
                  <span>Zoom in</span>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={crop.zoom <= 1}
                onClick={() => applyImageEdit({
                  ...image,
                  crop: {
                    ...crop,
                    zoom: Math.max(1, Math.round((crop.zoom - 0.25) * 100) / 100),
                  },
                })}
              >
                <span className="page-image-context-menu__item-main">
                  <Glyph icon={ZoomOut} size={18} />
                  <span>Zoom out</span>
                </span>
              </button>

              <div className="page-image-context-menu__separator" role="separator" />
              <div className="page-image-context-menu__heading" aria-hidden="true">POSITION</div>
              <button type="button" role="menuitem" onClick={exitImageEdit}>
                <span className="page-image-context-menu__item-main">
                  <Glyph icon={Move} size={18} />
                  <span>Move image</span>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => applyImageEdit({
                  ...image,
                  crop: { ...DEFAULT_CROP },
                  rotation: 0,
                  flipX: false,
                  flipY: false,
                })}
              >
                <span className="page-image-context-menu__item-main">
                  <Glyph icon={RefreshCw} size={18} />
                  <span>Reset image</span>
                </span>
              </button>

              <div className="page-image-context-menu__separator" role="separator" />
              <button type="button" role="menuitem" onClick={exitImageEdit}>
                <span className="page-image-context-menu__item-main">
                  <Glyph icon={ChevronRight} size={18} />
                  <span>Exit</span>
                </span>
              </button>
            </>
          ) : (
            <>
          <div className="page-image-context-menu__heading" aria-hidden="true">CAPTION</div>
          <button
            type="button"
            role="menuitem"
            className="page-image-context-menu__caption-trigger"
            onClick={() => {
              setCaptionDraft(image.caption ?? "");
              setCoverSubmenuOpen(false);
              setVerticalSubmenuOpen(false);
              setCaptionEditorOpen(true);
              setContextMenu(null);
            }}
          >
            <span className="page-image-context-menu__item-main">
              <Glyph icon={Type} size={18} />
              <span>{image.caption?.trim() ? "Edit caption" : "Add caption"}</span>
            </span>
          </button>

          <div className="page-image-context-menu__separator" role="separator" />
          <div className="page-image-context-menu__heading" aria-hidden="true">IMAGE</div>
          <button
            type="button"
            role="menuitem"
            disabled={Boolean(image.locked)}
            onClick={() => {
              setContextMenu(null);
              setCoverSubmenuOpen(false);
              setVerticalSubmenuOpen(false);
              onCropToggle();
              rootRef.current?.focus();
            }}
          >
            <span className="page-image-context-menu__item-main">
              <Glyph icon={Crop} size={18} />
              <span>{cropping ? "Exit crop mode" : "Edit image"}</span>
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              setCoverSubmenuOpen(false);
              setVerticalSubmenuOpen(false);
              if (cropping) onCropToggle();
              onChange({ ...image, locked: !image.locked });
              rootRef.current?.focus();
            }}
          >
            <span className="page-image-context-menu__item-main">
              <Glyph icon={image.locked ? Unlock : Lock} size={18} />
              <span>{image.locked ? "Unlock image" : "Lock image"}</span>
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              setCoverSubmenuOpen(false);
              setVerticalSubmenuOpen(false);
              replaceInputRef.current?.click();
            }}
          >
            <span className="page-image-context-menu__item-main">
              <Glyph icon={RefreshCw} size={18} />
              <span>Replace image</span>
            </span>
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
            <span className="page-image-context-menu__item-main">
              <Glyph icon={Copy} size={18} />
              <span>Copy image</span>
            </span>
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
              focusSelectedImage();
            }}
          >
            <span className="page-image-context-menu__item-main">
              <Glyph icon={ClipboardPaste} size={18} />
              <span>Paste image</span>
            </span>
            <span className="page-image-context-menu__shortcut">Ctrl / ⌘ + V</span>
          </button>

          <div className="page-image-context-menu__separator" role="separator" />
          <div className="page-image-context-menu__heading" aria-hidden="true">COVER</div>
          <div className="page-image-context-menu__submenu">
            <button
              type="button"
              role="menuitem"
              className="page-image-context-menu__submenu-trigger"
              aria-haspopup="menu"
              aria-expanded={coverSubmenuOpen}
              aria-controls={"page-image-cover-submenu-" + image.id}
              onClick={() => {
                const nextOpen = !coverSubmenuOpen;
                focusCoverSubmenuOnOpen.current = nextOpen;
                if (!nextOpen) setVerticalSubmenuOpen(false);
                setCoverSubmenuOpen(nextOpen);
              }}
            >
              <span className="page-image-context-menu__item-main">
                <Glyph icon={ImageIcon} size={18} />
                <span>Set as cover</span>
              </span>
              <Glyph icon={ChevronRight} size={18} />
            </button>
            {coverSubmenuOpen && (
              <div
                ref={coverSubmenuRef}
                id={"page-image-cover-submenu-" + image.id}
                className={[
                  "page-image-context-menu__submenu-panel",
                  "page-image-context-menu__submenu-panel--" + coverSubmenuPlacement,
                  verticalSubmenuOpen ? "page-image-context-menu__submenu-panel--nested-open" : "",
                ].filter(Boolean).join(" ")}
                role="menu"
                aria-label="Cover orientation"
                onPointerMove={(event) => updateMenuIndicatorPosition(event.currentTarget, event.target)}
                onFocusCapture={(event) => updateMenuIndicatorPosition(event.currentTarget, event.target)}
              >
                {image.banner?.layout !== "horizontal" && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setContextMenu(null);
                      setCoverSubmenuOpen(false);
                      setVerticalSubmenuOpen(false);
                      onBannerAction({ layout: "horizontal" });
                      rootRef.current?.focus();
                    }}
                  >
                    <span className="page-image-context-menu__item-main">
                      <Glyph icon={RectangleHorizontal} size={18} />
                      <span>Horizontal</span>
                    </span>
                  </button>
                )}
                <div className="page-image-context-menu__nested">
                  <button
                    ref={verticalSubmenuTriggerRef}
                    type="button"
                    role="menuitem"
                    className="page-image-context-menu__submenu-trigger page-image-context-menu__vertical-trigger"
                    aria-haspopup="menu"
                    aria-expanded={verticalSubmenuOpen}
                    aria-controls={"page-image-vertical-submenu-" + image.id}
                    onClick={() => {
                      const nextOpen = !verticalSubmenuOpen;
                      focusVerticalSubmenuOnOpen.current = nextOpen;
                      setVerticalSubmenuOpen(nextOpen);
                    }}
                  >
                    <span className="page-image-context-menu__item-main">
                      <Glyph icon={RectangleVertical} size={18} />
                      <span>Vertical</span>
                    </span>
                    <Glyph icon={ChevronRight} size={18} />
                  </button>
                  {verticalSubmenuOpen && (
                    <div
                      ref={verticalSubmenuRef}
                      id={"page-image-vertical-submenu-" + image.id}
                      className={[
                        "page-image-context-menu__submenu-panel",
                        "page-image-context-menu__nested-panel",
                        "page-image-context-menu__nested-panel--" + verticalSubmenuPlacement,
                      ].join(" ")}
                      role="menu"
                      aria-label="Vertical banner side"
                      onPointerMove={(event) => updateMenuIndicatorPosition(event.currentTarget, event.target)}
                      onFocusCapture={(event) => updateMenuIndicatorPosition(event.currentTarget, event.target)}
                    >
                      {!(image.banner?.layout === "vertical" && image.banner.side === "left") && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setContextMenu(null);
                            setCoverSubmenuOpen(false);
                            setVerticalSubmenuOpen(false);
                            onBannerAction({ layout: "vertical", side: "left" });
                            rootRef.current?.focus();
                          }}
                        >
                          <span className="page-image-context-menu__item-main">
                            <Glyph icon={PanelLeft} size={18} />
                            <span>Left</span>
                          </span>
                        </button>
                      )}
                      {!(image.banner?.layout === "vertical" && image.banner.side === "right") && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setContextMenu(null);
                            setCoverSubmenuOpen(false);
                            setVerticalSubmenuOpen(false);
                            onBannerAction({ layout: "vertical", side: "right" });
                            rootRef.current?.focus();
                          }}
                        >
                          <span className="page-image-context-menu__item-main">
                            <Glyph icon={PanelRight} size={18} />
                            <span>Right</span>
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          {image.banner && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                setCoverSubmenuOpen(false);
                setVerticalSubmenuOpen(false);
                onBannerAction(null);
                rootRef.current?.focus();
              }}
            >
              <span className="page-image-context-menu__item-main">
                <Glyph icon={PinOff} size={18} />
                <span>Unpin Image</span>
              </span>
            </button>
          )}

          <div className="page-image-context-menu__separator" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="page-image-context-menu__danger"
            onClick={() => {
              setContextMenu(null);
              setCoverSubmenuOpen(false);
              setVerticalSubmenuOpen(false);
              onRemove();
            }}
          >
            <span className="page-image-context-menu__item-main">
              <Glyph icon={Trash2} size={18} />
              <span>Remove image</span>
            </span>
            <span className="page-image-context-menu__shortcut">Delete</span>
          </button>
            </>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

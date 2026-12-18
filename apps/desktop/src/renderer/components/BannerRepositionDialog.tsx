import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import { createPortal } from "react-dom";
import { Maximize2, PanelLeft, PanelRight, RectangleHorizontal, RectangleVertical, RotateCcw, Target, X } from "lucide-react";
import type { NoteBanner, NoteBannerCrop } from "@kos/domain";
import { NOTE_BANNER_MAX_ZOOM, NOTE_BANNER_MIN_ZOOM } from "@kos/domain";
import { Glyph } from "./Glyph";
import { BannerFrameImage, getBannerFrameMetrics } from "./BannerFrameImage";

interface BannerRepositionDialogProps {
  banner: NoteBanner;
  onCancel: () => void;
  onPreview: (banner: NoteBanner) => void;
  onSave: (banner: NoteBanner) => void;
}

interface DragOrigin {
  pointerId: number;
  clientX: number;
  clientY: number;
  cropX: number;
  cropY: number;
  panX: number;
  panY: number;
}

const DEFAULT_CROP: NoteBannerCrop = { x: 50, y: 50, zoom: 1 };
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Reposition directly on the banner frame: drag to pan, scroll to zoom,
 * and use the small floating frame tools. No separate editor window or
 * position-control panel is required.
 */
export function BannerRepositionDialog({ banner, onCancel, onPreview, onSave }: BannerRepositionDialogProps) {
  const [crop, setCrop] = useState<NoteBannerCrop>(banner.crop ?? DEFAULT_CROP);
  const [layout, setLayout] = useState<NoteBanner["layout"]>(banner.layout);
  const [side, setSide] = useState<NonNullable<NoteBanner["side"]>>(banner.side ?? "left");
  const [showGuides, setShowGuides] = useState(true);
  const [dragging, setDragging] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const dragOrigin = useRef<DragOrigin | null>(null);

  useEffect(() => {
    frameRef.current?.focus();
    document.body.classList.add("banner-customizing");
    return () => document.body.classList.remove("banner-customizing");
  }, []);

  useEffect(() => {
    onPreview({ ...banner, layout, side, crop });
  }, [banner, layout, side, crop, onPreview]);

  const updateCrop = (next: Partial<NoteBannerCrop>) => {
    setCrop((current) => ({ ...current, ...next }));
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const frame = frameRef.current;
    const image = frame?.querySelector("img");
    const rect = frame?.getBoundingClientRect();
    const metrics = frame && image && rect
      ? getBannerFrameMetrics(rect.width, rect.height, image.naturalWidth, image.naturalHeight, crop.zoom)
      : { panX: 0, panY: 0 };

    dragOrigin.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      cropX: crop.x,
      cropY: crop.y,
      panX: metrics.panX,
      panY: metrics.panY,
    };
    setDragging(true);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const origin = dragOrigin.current;
    const frame = frameRef.current;
    if (!origin || !frame || origin.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - origin.clientX;
    const deltaY = event.clientY - origin.clientY;

    // Convert physical pointer movement to the full available pan range for
    // each axis. A zero range means the image cannot move in that axis without
    // exposing an empty strip; zooming increases that axis' available range.
    updateCrop({
      x: origin.panX > 0
        ? clamp(origin.cropX - (deltaX * 50) / origin.panX, 0, 100)
        : origin.cropX,
      y: origin.panY > 0
        ? clamp(origin.cropY - (deltaY * 50) / origin.panY, 0, 100)
        : origin.cropY,
    });
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragOrigin.current?.pointerId !== event.pointerId) return;
    dragOrigin.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleFrameKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const movement = event.shiftKey ? 5 : 1;
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    } else if (event.key === "ArrowLeft") {
      updateCrop({ x: clamp(crop.x - movement, 0, 100) });
    } else if (event.key === "ArrowRight") {
      updateCrop({ x: clamp(crop.x + movement, 0, 100) });
    } else if (event.key === "ArrowUp") {
      updateCrop({ y: clamp(crop.y - movement, 0, 100) });
    } else if (event.key === "ArrowDown") {
      updateCrop({ y: clamp(crop.y + movement, 0, 100) });
    } else if (event.key === "+" || event.key === "=") {
      updateCrop({ zoom: Math.round(clamp(crop.zoom + 0.1, NOTE_BANNER_MIN_ZOOM, NOTE_BANNER_MAX_ZOOM) * 100) / 100 });
    } else if (event.key === "-") {
      updateCrop({ zoom: Math.round(clamp(crop.zoom - 0.1, NOTE_BANNER_MIN_ZOOM, NOTE_BANNER_MAX_ZOOM) * 100) / 100 });
    } else {
      return;
    }
    event.preventDefault();
  };

  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const steps = clamp(Math.round(Math.abs(event.deltaY) / 100), 1, 5);
    const delta = (event.deltaY < 0 ? 1 : -1) * 0.1 * steps;
    updateCrop({
      zoom: Math.round(clamp(crop.zoom + delta, NOTE_BANNER_MIN_ZOOM, NOTE_BANNER_MAX_ZOOM) * 100) / 100,
    });
  };

  const handleSave = () => onSave({ ...banner, layout, side, crop });

  const frame = (
    <div
      className={"banner-reposition-frame banner-reposition-frame--" + layout + (layout === "vertical" ? " banner-reposition-frame--" + side : "") + (dragging ? " is-dragging" : "")}
      data-banner-layout={layout}
      data-banner-side={side}
      style={{
        ...(banner.height === undefined ? {} : { "--note-banner-horizontal-height": banner.height + "px" }),
        ...(banner.width === undefined ? {} : { "--note-banner-vertical-width": banner.width + "px" }),
      } as CSSProperties}
      ref={frameRef}
      role="dialog"
      aria-modal="true"
      aria-label={"Reposition " + layout + " banner"}
      aria-describedby="banner-reposition-hint"
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={handleFrameKeyDown}
      onWheel={handleWheel}
    >
      <BannerFrameImage banner={{ ...banner, layout, side, crop }} />
      {showGuides && (
        <div className="banner-reposition-guides" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
          <span className="banner-reposition-guides__center" />
        </div>
      )}

      <span className="banner-reposition-frame-label">FRAME · {layout.toUpperCase()}</span>
      <span id="banner-reposition-hint" className="banner-reposition-hint">
        Drag to reposition · Scroll or use + / − to zoom
      </span>

      <div className="banner-reposition-tools" aria-label="Banner frame tools">
        <button
          type="button"
          data-action="toggle-banner-layout"
          aria-label={"Switch to " + (layout === "horizontal" ? "vertical" : "horizontal") + " banner layout"}
          title={"Switch to " + (layout === "horizontal" ? "vertical" : "horizontal")}
          onClick={() => setLayout((current) => current === "horizontal" ? "vertical" : "horizontal")}
        >
          <Glyph icon={layout === "horizontal" ? RectangleVertical : RectangleHorizontal} size={14} />
        </button>
        {layout === "vertical" && (
          <button
            type="button"
            data-action="toggle-banner-side"
            aria-label={"Move vertical banner to the " + (side === "left" ? "right" : "left")}
            title={"Move to " + (side === "left" ? "right" : "left")}
            onClick={() => setSide((current) => current === "left" ? "right" : "left")}
          >
            <Glyph icon={side === "left" ? PanelRight : PanelLeft} size={14} />
          </button>
        )}
        <button
          type="button"
          className={showGuides ? "is-active" : ""}
          aria-label="Toggle guides"
          aria-pressed={showGuides}
          title="Guides"
          onClick={() => setShowGuides((value) => !value)}
        >
          <Glyph icon={Maximize2} size={14} />
        </button>
        <button type="button" aria-label="Center image" title="Center" onClick={() => updateCrop({ x: 50, y: 50 })}>
          <Glyph icon={Target} size={14} />
        </button>
        <button type="button" aria-label="Reset image position" title="Reset" onClick={() => setCrop(DEFAULT_CROP)}>
          <Glyph icon={RotateCcw} size={14} />
        </button>
        <button type="button" aria-label="Close reposition editor" title="Cancel" onClick={onCancel}>
          <Glyph icon={X} size={15} />
        </button>
      </div>

      <button
        type="button"
        className="banner-reposition-apply"
        data-action="apply-banner-position"
        onClick={handleSave}
      >
        Apply
      </button>
      <span className="banner-reposition-zoom" aria-live="polite">{Math.round(crop.zoom * 100)}%</span>
    </div>
  );

  return createPortal(
    <div className="banner-reposition-overlay">
      {frame}
    </div>,
    document.body,
  );
}

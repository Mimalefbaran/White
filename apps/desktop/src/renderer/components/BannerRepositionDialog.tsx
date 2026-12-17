import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Maximize2, Minus, Plus, RotateCcw, Target, X } from "lucide-react";
import type { NoteBanner, NoteBannerCrop } from "@kos/domain";
import { NOTE_BANNER_MAX_ZOOM, NOTE_BANNER_MIN_ZOOM } from "@kos/domain";
import { Glyph } from "./Glyph";

interface BannerRepositionDialogProps {
  banner: NoteBanner;
  onCancel: () => void;
  onSave: (banner: NoteBanner) => void;
}

interface DragOrigin {
  pointerId: number;
  clientX: number;
  clientY: number;
  cropX: number;
  cropY: number;
}

const DEFAULT_CROP: NoteBannerCrop = { x: 50, y: 50, zoom: 1 };
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * A frame-based crop editor. Drag to pan the image, use the precision controls
 * for focal position and zoom, and preview the exact saved banner treatment.
 */
export function BannerRepositionDialog({ banner, onCancel, onSave }: BannerRepositionDialogProps) {
  const [crop, setCrop] = useState<NoteBannerCrop>(banner.crop ?? DEFAULT_CROP);
  const [showGuides, setShowGuides] = useState(true);
  const [dragging, setDragging] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const dragOrigin = useRef<DragOrigin | null>(null);

  const updateCrop = (next: Partial<NoteBannerCrop>) => {
    setCrop((current) => ({ ...current, ...next }));
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragOrigin.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      cropX: crop.x,
      cropY: crop.y,
    };
    setDragging(true);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const origin = dragOrigin.current;
    const frame = frameRef.current;
    if (!origin || !frame || origin.pointerId !== event.pointerId) return;
    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    updateCrop({
      x: clamp(origin.cropX - ((event.clientX - origin.clientX) / rect.width) * 100, 0, 100),
      y: clamp(origin.cropY - ((event.clientY - origin.clientY) / rect.height) * 100, 0, 100),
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
    if (event.key === "ArrowLeft") updateCrop({ x: clamp(crop.x - movement, 0, 100) });
    else if (event.key === "ArrowRight") updateCrop({ x: clamp(crop.x + movement, 0, 100) });
    else if (event.key === "ArrowUp") updateCrop({ y: clamp(crop.y - movement, 0, 100) });
    else if (event.key === "ArrowDown") updateCrop({ y: clamp(crop.y + movement, 0, 100) });
    else return;
    event.preventDefault();
  };

  const adjustZoom = (delta: number) => {
    updateCrop({ zoom: Math.round(clamp(crop.zoom + delta, NOTE_BANNER_MIN_ZOOM, NOTE_BANNER_MAX_ZOOM) * 100) / 100 });
  };

  const handleSave = () => onSave({ ...banner, crop });

  return createPortal(
    <div
      className="banner-reposition-backdrop"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      <section
        className="banner-reposition-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="banner-reposition-title"
        aria-describedby="banner-reposition-help"
      >
        <header className="banner-reposition-header">
          <div className="banner-reposition-heading">
            <span className="banner-reposition-eyebrow">FRAME EDITOR</span>
            <h2 id="banner-reposition-title">Reposition Banner</h2>
            <p id="banner-reposition-help">Drag the image inside the frame or use the controls for precise positioning.</p>
          </div>
          <button type="button" className="banner-reposition-close" aria-label="Close reposition editor" onClick={onCancel}>
            <Glyph icon={X} size={18} stroke={1.6} />
          </button>
        </header>

        <div className={"banner-reposition-workspace banner-reposition-workspace--" + banner.layout}>
          <div className={"banner-reposition-frame banner-reposition-frame--" + banner.layout + (dragging ? " is-dragging" : "")}
            ref={frameRef}
            role="group"
            aria-label="Banner frame preview. Drag to reposition. Use arrow keys for one-percent adjustments and Shift plus arrow for five-percent adjustments."
            tabIndex={0}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={handleFrameKeyDown}
          >
            <img
              src={banner.src}
              alt={banner.alt}
              draggable={false}
              style={{
                objectPosition: crop.x + "% " + crop.y + "%",
                transform: "scale(" + crop.zoom + ")",
                transformOrigin: "center center",
              }}
            />
            {showGuides && (
              <div className="banner-reposition-guides" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
                <span className="banner-reposition-guides__center" />
              </div>
            )}
            <span className="banner-reposition-frame-label">FRAME · {banner.layout.toUpperCase()}</span>
          </div>
        </div>

        <div className="banner-reposition-controls">
          <div className="banner-reposition-control">
            <div className="banner-reposition-control__top">
              <label htmlFor="banner-zoom">Zoom</label>
              <output htmlFor="banner-zoom">{Math.round(crop.zoom * 100)}%</output>
            </div>
            <div className="banner-reposition-slider-row">
              <button type="button" aria-label="Zoom out" onClick={() => adjustZoom(-0.1)} disabled={crop.zoom <= NOTE_BANNER_MIN_ZOOM}>
                <Glyph icon={Minus} size={14} />
              </button>
              <input
                id="banner-zoom"
                aria-label="Banner zoom"
                type="range"
                min={NOTE_BANNER_MIN_ZOOM}
                max={NOTE_BANNER_MAX_ZOOM}
                step={0.05}
                value={crop.zoom}
                onChange={(event) => updateCrop({ zoom: Number(event.target.value) })}
              />
              <button type="button" aria-label="Zoom in" onClick={() => adjustZoom(0.1)} disabled={crop.zoom >= NOTE_BANNER_MAX_ZOOM}>
                <Glyph icon={Plus} size={14} />
              </button>
            </div>
          </div>

          <div className="banner-reposition-control">
            <div className="banner-reposition-control__top">
              <label htmlFor="banner-position-x">Position X</label>
              <output htmlFor="banner-position-x">{Math.round(crop.x)}%</output>
            </div>
            <input
              id="banner-position-x"
              aria-label="Banner position X"
              type="range"
              min="0"
              max="100"
              step="1"
              value={crop.x}
              onChange={(event) => updateCrop({ x: Number(event.target.value) })}
            />
          </div>

          <div className="banner-reposition-control">
            <div className="banner-reposition-control__top">
              <label htmlFor="banner-position-y">Position Y</label>
              <output htmlFor="banner-position-y">{Math.round(crop.y)}%</output>
            </div>
            <input
              id="banner-position-y"
              aria-label="Banner position Y"
              type="range"
              min="0"
              max="100"
              step="1"
              value={crop.y}
              onChange={(event) => updateCrop({ y: Number(event.target.value) })}
            />
          </div>

          <div className="banner-reposition-tools">
            <button type="button" className={showGuides ? "is-active" : ""} aria-pressed={showGuides} onClick={() => setShowGuides((value) => !value)}>
              <Glyph icon={Maximize2} size={13} />
              <span>Guides</span>
            </button>
            <button type="button" onClick={() => setCrop((current) => ({ ...current, x: 50, y: 50 }))}>
              <Glyph icon={Target} size={13} />
              <span>Center</span>
            </button>
            <button type="button" onClick={() => setCrop(DEFAULT_CROP)}>
              <Glyph icon={RotateCcw} size={13} />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <footer className="banner-reposition-footer">
          <span>Changes are saved with this note.</span>
          <div>
            <button type="button" className="banner-reposition-cancel" onClick={onCancel}>Cancel</button>
            <button type="button" className="banner-reposition-apply" data-action="apply-banner-position" onClick={handleSave}>Apply</button>
          </div>
        </footer>
      </section>
    </div>,
    document.body,
  );
}

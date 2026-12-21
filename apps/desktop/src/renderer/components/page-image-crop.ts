import type { NotePageImageCrop } from "@kos/domain";

export const MIN_IMAGE_CROP_ZOOM = 1;
export const MAX_IMAGE_CROP_ZOOM = 3;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function normalizeImageCrop(crop: NotePageImageCrop): NotePageImageCrop {
  return {
    x: clamp(Number.isFinite(crop.x) ? crop.x : 50, 0, 100),
    y: clamp(Number.isFinite(crop.y) ? crop.y : 50, 0, 100),
    // Persisted values from older versions must never zoom below cover scale.
    zoom: clamp(
      Number.isFinite(crop.zoom) ? crop.zoom : MIN_IMAGE_CROP_ZOOM,
      MIN_IMAGE_CROP_ZOOM,
      MAX_IMAGE_CROP_ZOOM,
    ),
  };
}

/**
 * The transformed img element already matches the frame's aspect ratio and
 * uses object-fit: cover. Its safe pan range is therefore half the overflow
 * of the transformed frame, not the natural source-image dimensions.
 */
export function calculateCropPanLimits(
  frameWidth: number,
  frameHeight: number,
  zoom: number,
): { x: number; y: number } {
  const safeZoom = clamp(
    Number.isFinite(zoom) ? zoom : MIN_IMAGE_CROP_ZOOM,
    MIN_IMAGE_CROP_ZOOM,
    MAX_IMAGE_CROP_ZOOM,
  );
  return {
    x: Math.max(0, (frameWidth * safeZoom - frameWidth) / 2),
    y: Math.max(0, (frameHeight * safeZoom - frameHeight) / 2),
  };
}

export function cropTransform(
  frameWidth: number,
  frameHeight: number,
  crop: NotePageImageCrop,
): string {
  const normalized = normalizeImageCrop(crop);
  const pan = calculateCropPanLimits(frameWidth, frameHeight, normalized.zoom);
  const offsetX = ((50 - normalized.x) / 50) * pan.x;
  const offsetY = ((50 - normalized.y) / 50) * pan.y;
  return 'translate3d(' + offsetX + 'px, ' + offsetY + 'px, 0) scale(' + normalized.zoom + ')';
}
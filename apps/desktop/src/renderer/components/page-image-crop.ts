import type { NotePageImageCrop } from "@kos/domain";

export const MIN_IMAGE_CROP_ZOOM = 1;
export const MAX_IMAGE_CROP_ZOOM = 3;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function normalizeImageCrop(crop: NotePageImageCrop): NotePageImageCrop {
  return {
    x: clamp(Number.isFinite(crop.x) ? crop.x : 50, 0, 100),
    y: clamp(Number.isFinite(crop.y) ? crop.y : 50, 0, 100),
    zoom: clamp(Number.isFinite(crop.zoom) ? crop.zoom : MIN_IMAGE_CROP_ZOOM, MIN_IMAGE_CROP_ZOOM, MAX_IMAGE_CROP_ZOOM),
  };
}

export interface CropImageLayout {
  width: number;
  height: number;
  left: number;
  top: number;
  panX: number;
  panY: number;
}

function getCoverSize(frameWidth: number, frameHeight: number, naturalWidth: number, naturalHeight: number, zoom: number) {
  const safeWidth = Math.max(1, naturalWidth);
  const safeHeight = Math.max(1, naturalHeight);
  const coverScale = Math.max(frameWidth / safeWidth, frameHeight / safeHeight);
  return { width: safeWidth * coverScale * zoom, height: safeHeight * coverScale * zoom };
}

/** Compute crop pan from the actual source-image overflow after object-fit: cover. */
export function calculateCropPanLimits(
  frameWidth: number, frameHeight: number, naturalWidth: number, naturalHeight: number, zoom: number,
): { x: number; y: number } {
  const safeZoom = clamp(Number.isFinite(zoom) ? zoom : MIN_IMAGE_CROP_ZOOM, MIN_IMAGE_CROP_ZOOM, MAX_IMAGE_CROP_ZOOM);
  const rendered = getCoverSize(frameWidth, frameHeight, naturalWidth, naturalHeight, safeZoom);
  return { x: Math.max(0, (rendered.width - frameWidth) / 2), y: Math.max(0, (rendered.height - frameHeight) / 2) };
}

/** Return a naturally-proportioned image size and its offset inside the crop frame. */
export function calculateCropImageLayout(
  frameWidth: number, frameHeight: number, naturalWidth: number, naturalHeight: number, crop: NotePageImageCrop,
): CropImageLayout {
  const normalized = normalizeImageCrop(crop);
  const rendered = getCoverSize(frameWidth, frameHeight, naturalWidth, naturalHeight, normalized.zoom);
  const panX = Math.max(0, (rendered.width - frameWidth) / 2);
  const panY = Math.max(0, (rendered.height - frameHeight) / 2);
  const offsetX = ((50 - normalized.x) / 50) * panX;
  const offsetY = ((50 - normalized.y) / 50) * panY;
  return {
    width: rendered.width,
    height: rendered.height,
    left: (frameWidth - rendered.width) / 2 + offsetX,
    top: (frameHeight - rendered.height) / 2 + offsetY,
    panX,
    panY,
  };
}
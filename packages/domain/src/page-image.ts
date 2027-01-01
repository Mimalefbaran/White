/** An image owned by a note page, either freely positioned or locked as a banner. */
export interface NotePageImageCrop {
  /** Horizontal focal position inside the frame, from 0 (left) to 100 (right). */
  x: number;
  /** Vertical focal position inside the frame, from 0 (top) to 100 (bottom). */
  y: number;
  /** Additional zoom above the default Fill crop. */
  zoom: number;
}

/** Per-corner frame radii in CSS pixels. */
export interface NotePageImageBorderRadius {
  topLeft: number;
  topRight: number;
  bottomRight: number;
  bottomLeft: number;
}

export type NotePageImageBannerLayout = "horizontal" | "vertical";
export type NotePageImageBannerSide = "left" | "right";

/** Supported raster image types stored in the local content-addressed blob store. */
export type NoteImageMediaType = "image/webp" | "image/png" | "image/jpeg";

export interface NotePageImageBanner {
  layout: NotePageImageBannerLayout;
  /** Only used for a vertical banner; older values default to the left. */
  side?: NotePageImageBannerSide;
}

export const MAX_NOTE_PAGE_IMAGE_CAPTION_LENGTH = 500;

export interface NotePageImage {
  id: string;
  /** A legacy raster data URL or a content-addressed local reference (blob:<BLAKE3>). */
  src: string;
  alt: string;
  /** Optional user-visible text displayed directly below the image. */
  caption?: string;
  /** Free-image position in CSS pixels, relative to div.page; banners use their edge anchor. */
  x: number;
  y: number;
  /** Frame dimensions in CSS pixels. Banner width/height controls the single resize axis. */
  width: number;
  height: number;
  crop?: NotePageImageCrop;
  /** Optional independent corner radii, clamped against the current frame size. */
  borderRadius?: NotePageImageBorderRadius;
  /** When present, the image is locked into a page banner frame. */
  banner?: NotePageImageBanner;
  /** Rotation clockwise, constrained to quarter turns. */
  rotation?: 0 | 90 | 180 | 270;
  /** Horizontal mirror transform. */
  flipX?: boolean;
  /** Vertical mirror transform. */
  flipY?: boolean;
  /** When true, the image cannot be moved, resized, or cropped. */
  locked?: boolean;
}

export const MAX_NOTE_PAGE_IMAGES = 50;
export const MAX_NOTE_PAGE_IMAGE_DATA_URL_LENGTH = 3_800_000;
export const NOTE_PAGE_IMAGE_MIN_SIZE = 32;
export const NOTE_PAGE_IMAGE_MAX_SIZE = 8192;
/** A corner can never consume more than 24% of the frame's shorter side. */
export const NOTE_PAGE_IMAGE_BORDER_RADIUS_MAX_RATIO = 0.24;
export const MAX_NOTE_PAGE_IMAGE_BORDER_RADIUS = Math.floor(
  NOTE_PAGE_IMAGE_MAX_SIZE * NOTE_PAGE_IMAGE_BORDER_RADIUS_MAX_RATIO,
);
export const NOTE_PAGE_IMAGE_MIN_ZOOM = 1;
export const NOTE_PAGE_IMAGE_MAX_ZOOM = 3;

const PAGE_IMAGE_DATA_URL = /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
const PAGE_IMAGE_BLOB_REF = /^blob:[0-9a-f]{64}$/;

export function isNotePageImageCrop(value: unknown): value is NotePageImageCrop {
  if (value === null || typeof value !== "object") return false;
  const crop = value as Record<string, unknown>;
  return (
    typeof crop["x"] === "number" && Number.isFinite(crop["x"]) && crop["x"] >= 0 && crop["x"] <= 100 &&
    typeof crop["y"] === "number" && Number.isFinite(crop["y"]) && crop["y"] >= 0 && crop["y"] <= 100 &&
    typeof crop["zoom"] === "number" && Number.isFinite(crop["zoom"]) &&
    crop["zoom"] >= NOTE_PAGE_IMAGE_MIN_ZOOM && crop["zoom"] <= NOTE_PAGE_IMAGE_MAX_ZOOM
  );
}

export function isNotePageImageBorderRadius(value: unknown): value is NotePageImageBorderRadius {
  if (value === null || typeof value !== "object") return false;
  const radius = value as Record<string, unknown>;
  return (["topLeft", "topRight", "bottomRight", "bottomLeft"] as const).every((corner) => {
    const cornerRadius = radius[corner];
    return typeof cornerRadius === "number" &&
      Number.isFinite(cornerRadius) &&
      cornerRadius >= 0 &&
      cornerRadius <= MAX_NOTE_PAGE_IMAGE_BORDER_RADIUS;
  });
}

export function isNotePageImageBanner(value: unknown): value is NotePageImageBanner {
  if (value === null || typeof value !== "object") return false;
  const banner = value as Record<string, unknown>;
  return (
    (banner["layout"] === "horizontal" || banner["layout"] === "vertical") &&
    (banner["side"] === undefined || banner["side"] === "left" || banner["side"] === "right") &&
    (banner["layout"] !== "horizontal" || banner["side"] === undefined)
  );
}

export function isNotePageImage(value: unknown): value is NotePageImage {
  if (value === null || typeof value !== "object") return false;
  const image = value as Record<string, unknown>;
  return (
    typeof image["id"] === "string" && image["id"].length > 0 && image["id"].length <= 128 &&
    typeof image["src"] === "string" &&
    ((image["src"].length <= MAX_NOTE_PAGE_IMAGE_DATA_URL_LENGTH && PAGE_IMAGE_DATA_URL.test(image["src"])) ||
      PAGE_IMAGE_BLOB_REF.test(image["src"])) &&
    typeof image["alt"] === "string" && image["alt"].length <= 255 &&
    (image["caption"] === undefined || (
      typeof image["caption"] === "string" &&
      image["caption"].length <= MAX_NOTE_PAGE_IMAGE_CAPTION_LENGTH
    )) &&
    typeof image["x"] === "number" && Number.isFinite(image["x"]) && image["x"] >= -50_000 && image["x"] <= 50_000 &&
    typeof image["y"] === "number" && Number.isFinite(image["y"]) && image["y"] >= -50_000 && image["y"] <= 50_000 &&
    typeof image["width"] === "number" && Number.isFinite(image["width"]) &&
    image["width"] >= NOTE_PAGE_IMAGE_MIN_SIZE && image["width"] <= NOTE_PAGE_IMAGE_MAX_SIZE &&
    typeof image["height"] === "number" && Number.isFinite(image["height"]) &&
    image["height"] >= NOTE_PAGE_IMAGE_MIN_SIZE && image["height"] <= NOTE_PAGE_IMAGE_MAX_SIZE &&
    (image["crop"] === undefined || isNotePageImageCrop(image["crop"])) &&
    (image["borderRadius"] === undefined || isNotePageImageBorderRadius(image["borderRadius"])) &&
    (image["banner"] === undefined || isNotePageImageBanner(image["banner"])) &&
    (image["rotation"] === undefined || (
      typeof image["rotation"] === "number" &&
      Number.isInteger(image["rotation"]) &&
      ([0, 90, 180, 270] as number[]).includes(image["rotation"] as number)
    )) &&
    (image["flipX"] === undefined || typeof image["flipX"] === "boolean") &&
    (image["flipY"] === undefined || typeof image["flipY"] === "boolean") &&
    (image["locked"] === undefined || typeof image["locked"] === "boolean")
  );
}

export function isNotePageImageArray(value: unknown): value is NotePageImage[] {
  if (!Array.isArray(value) || value.length > MAX_NOTE_PAGE_IMAGES) return false;
  const ids = new Set<string>();
  for (const image of value) {
    if (!isNotePageImage(image) || ids.has(image.id)) return false;
    ids.add(image.id);
  }
  return true;
}

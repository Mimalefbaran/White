/** An image owned by a note page, either freely positioned or locked as a banner. */
export interface NotePageImageCrop {
  /** Horizontal focal position inside the frame, from 0 (left) to 100 (right). */
  x: number;
  /** Vertical focal position inside the frame, from 0 (top) to 100 (bottom). */
  y: number;
  /** Additional zoom above the default Fill crop. */
  zoom: number;
}

export type NotePageImageBannerLayout = "horizontal" | "vertical";
export type NotePageImageBannerSide = "left" | "right";

export interface NotePageImageBanner {
  layout: NotePageImageBannerLayout;
  /** Only used for a vertical banner; older values default to the left. */
  side?: NotePageImageBannerSide;
}

export interface NotePageImage {
  id: string;
  /** Locally rasterised image data; remote URLs and SVG payloads are refused. */
  src: string;
  alt: string;
  /** Free-image position in CSS pixels, relative to div.page; banners use their edge anchor. */
  x: number;
  y: number;
  /** Frame dimensions in CSS pixels. Banner width/height controls the single resize axis. */
  width: number;
  height: number;
  crop?: NotePageImageCrop;
  /** When present, the image is locked into a page banner frame. */
  banner?: NotePageImageBanner;
  /** Prevents accidental movement, resizing, crop edits, and deletion by keyboard. */
  locked?: boolean;
  /** Keeps the image in the layer list while removing it from the page canvas. */
  hidden?: boolean;
  /** Stable identifier shared by images that move together as a group. */
  groupId?: string;
}

export const MAX_NOTE_PAGE_IMAGES = 50;
export const MAX_NOTE_PAGE_IMAGE_DATA_URL_LENGTH = 3_800_000;
export const NOTE_PAGE_IMAGE_MIN_SIZE = 32;
export const NOTE_PAGE_IMAGE_MAX_SIZE = 8192;
export const NOTE_PAGE_IMAGE_MIN_ZOOM = 1;
export const NOTE_PAGE_IMAGE_MAX_ZOOM = 3;

const PAGE_IMAGE_DATA_URL = /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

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
    image["src"].length <= MAX_NOTE_PAGE_IMAGE_DATA_URL_LENGTH &&
    PAGE_IMAGE_DATA_URL.test(image["src"]) &&
    typeof image["alt"] === "string" && image["alt"].length <= 255 &&
    typeof image["x"] === "number" && Number.isFinite(image["x"]) && image["x"] >= -50_000 && image["x"] <= 50_000 &&
    typeof image["y"] === "number" && Number.isFinite(image["y"]) && image["y"] >= -50_000 && image["y"] <= 50_000 &&
    typeof image["width"] === "number" && Number.isFinite(image["width"]) &&
    image["width"] >= NOTE_PAGE_IMAGE_MIN_SIZE && image["width"] <= NOTE_PAGE_IMAGE_MAX_SIZE &&
    typeof image["height"] === "number" && Number.isFinite(image["height"]) &&
    image["height"] >= NOTE_PAGE_IMAGE_MIN_SIZE && image["height"] <= NOTE_PAGE_IMAGE_MAX_SIZE &&
    (image["crop"] === undefined || isNotePageImageCrop(image["crop"])) &&
    (image["banner"] === undefined || isNotePageImageBanner(image["banner"])) &&
    (image["locked"] === undefined || typeof image["locked"] === "boolean") &&
    (image["hidden"] === undefined || typeof image["hidden"] === "boolean") &&
    (image["groupId"] === undefined || (typeof image["groupId"] === "string" && image["groupId"].length > 0 && image["groupId"].length <= 128)) &&
    (image["locked"] === undefined || typeof image["locked"] === "boolean") &&
    (image["hidden"] === undefined || typeof image["hidden"] === "boolean") &&
    (image["groupId"] === undefined || (
      typeof image["groupId"] === "string" &&
      image["groupId"].length > 0 &&
      image["groupId"].length <= 128
    ))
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

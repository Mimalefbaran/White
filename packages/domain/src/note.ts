import { canonicalJson, type Json } from "./canonical.js";
import { isNotePageImageArray, type NotePageImage } from "./page-image.js";
import { blake3Hex } from "./hash.js";

/**
 * Canonical note format (cloud-first §14.2, §16.6 item 4): ProseMirror JSON
 * with stable block ids. Optional presentation metadata is stored with the
 * note so it follows the same immutable-version and replication guarantees.
 */
export interface PMMark {
  type: string;
  attrs?: Record<string, Json>;
}

export interface PMNode {
  type: string;
  attrs?: Record<string, Json>;
  content?: PMNode[];
  marks?: PMMark[];
  text?: string;
}

export type NoteBannerLayout = "horizontal" | "vertical";
export type NoteBannerSide = "left" | "right";

export const NOTE_BANNER_MIN_HORIZONTAL_HEIGHT = 120;
export const NOTE_BANNER_MAX_HORIZONTAL_HEIGHT = 560;
export const NOTE_BANNER_MIN_VERTICAL_WIDTH = 120;
export const NOTE_BANNER_MAX_VERTICAL_WIDTH = 480;

export interface NoteBannerCrop {
  /** Horizontal focal position inside the frame, from 0 (left) to 100 (right). */
  x: number;
  /** Vertical focal position inside the frame, from 0 (top) to 100 (bottom). */
  y: number;
  /** Additional zoom above the default Fill crop. */
  zoom: number;
}

export interface NoteBanner {
  layout: NoteBannerLayout;
  /** Vertical banner placement; omitted values remain on the left for older notes. */
  side?: NoteBannerSide;
  /** Optional frame height for horizontal banners, in CSS pixels. */
  height?: number;
  /** Optional frame width for vertical banners, in CSS pixels. */
  width?: number;
  /** A legacy raster data URL or content-addressed local blob reference. */
  src: string;
  alt: string;
  /** Optional crop controls; absent means the default centred Fill view. */
  crop?: NoteBannerCrop;
}

export interface NoteBody {
  /** Body schema version (bump together with an upcaster when the shape changes). */
  schema: 1;
  title: string;
  /** A ProseMirror `doc` node. */
  doc: PMNode;
  /** Freely positioned images inside div.page. */
  images?: NotePageImage[];
  /** Legacy cover metadata, read only for migration of existing notes. */
  banner?: NoteBanner;
}

export const NOTE_BODY_SCHEMA = 1 as const;
export const MAX_NOTE_BANNER_DATA_URL_LENGTH = 3_800_000;
export const NOTE_BANNER_MIN_ZOOM = 1;
export const NOTE_BANNER_MAX_ZOOM = 3;

/** Inline nodes never carry block ids. */
const INLINE_NODE_TYPES = new Set(["text", "hardBreak", "mathExpression"]);
const BANNER_DATA_URL = /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

export function emptyDoc(): PMNode {
  return { type: "doc", content: [{ type: "paragraph" }] };
}

export function isPMNode(value: unknown): value is PMNode {
  if (value === null || typeof value !== "object") return false;
  const n = value as Record<string, unknown>;
  if (typeof n["type"] !== "string") return false;
  if (n["text"] !== undefined && typeof n["text"] !== "string") return false;
  if (n["content"] !== undefined) {
    if (!Array.isArray(n["content"])) return false;
    if (!(n["content"] as unknown[]).every(isPMNode)) return false;
  }
  return true;
}

export function isNoteBannerCrop(value: unknown): value is NoteBannerCrop {
  if (value === null || typeof value !== "object") return false;
  const crop = value as Record<string, unknown>;
  return (
    typeof crop["x"] === "number" &&
    Number.isFinite(crop["x"]) &&
    crop["x"] >= 0 &&
    crop["x"] <= 100 &&
    typeof crop["y"] === "number" &&
    Number.isFinite(crop["y"]) &&
    crop["y"] >= 0 &&
    crop["y"] <= 100 &&
    typeof crop["zoom"] === "number" &&
    Number.isFinite(crop["zoom"]) &&
    crop["zoom"] >= NOTE_BANNER_MIN_ZOOM &&
    crop["zoom"] <= NOTE_BANNER_MAX_ZOOM
  );
}

/** Banner data is deliberately restricted to safe, locally rasterised images. */
export function isNoteBanner(value: unknown): value is NoteBanner {
  if (value === null || typeof value !== "object") return false;
  const banner = value as Record<string, unknown>;
  return (
    (banner["layout"] === "horizontal" || banner["layout"] === "vertical") &&
    (banner["side"] === undefined || banner["side"] === "left" || banner["side"] === "right") &&
    typeof banner["src"] === "string" &&
    ((banner["src"].length <= MAX_NOTE_BANNER_DATA_URL_LENGTH && BANNER_DATA_URL.test(banner["src"])) ||
      /^blob:[0-9a-f]{64}$/.test(banner["src"])) &&
    typeof banner["alt"] === "string" &&
    banner["alt"].length <= 255 &&
    (banner["height"] === undefined || (
      typeof banner["height"] === "number" &&
      Number.isFinite(banner["height"]) &&
      banner["height"] >= NOTE_BANNER_MIN_HORIZONTAL_HEIGHT &&
      banner["height"] <= NOTE_BANNER_MAX_HORIZONTAL_HEIGHT
    )) &&
    (banner["width"] === undefined || (
      typeof banner["width"] === "number" &&
      Number.isFinite(banner["width"]) &&
      banner["width"] >= NOTE_BANNER_MIN_VERTICAL_WIDTH &&
      banner["width"] <= NOTE_BANNER_MAX_VERTICAL_WIDTH
    )) &&
    (banner["crop"] === undefined || isNoteBannerCrop(banner["crop"]))
  );
}

export function isNoteBody(value: unknown): value is NoteBody {
  if (value === null || typeof value !== "object") return false;
  const b = value as Record<string, unknown>;
  return (
    b["schema"] === NOTE_BODY_SCHEMA &&
    typeof b["title"] === "string" &&
    isPMNode(b["doc"]) &&
    (b["doc"] as PMNode).type === "doc" &&
    (b["images"] === undefined || isNotePageImageArray(b["images"])) &&
    (b["banner"] === undefined || isNoteBanner(b["banner"]))
  );
}

/**
 * Returns a copy of `doc` in which every block node has a unique `attrs.id`.
 * Existing unique ids are preserved (stability is the whole point: a later
 * CRDT conversion is cheap only if block ids never change); missing or
 * duplicated ids are filled from `newId`.
 */
export function ensureBlockIds(doc: PMNode, newId: () => string): PMNode {
  const seen = new Set<string>();
  const visit = (node: PMNode, isRoot: boolean): PMNode => {
    const copy: PMNode = { ...node };
    if (node.attrs) copy.attrs = { ...node.attrs };
    if (node.content) copy.content = node.content.map((c) => visit(c, false));
    if (!isRoot && !INLINE_NODE_TYPES.has(node.type)) {
      const existing = copy.attrs?.["id"];
      let id = typeof existing === "string" && existing.length > 0 ? existing : undefined;
      if (id === undefined || seen.has(id)) id = newId();
      seen.add(id);
      copy.attrs = { ...(copy.attrs ?? {}), id };
    }
    return copy;
  };
  return visit(doc, true);
}

/** Serialises a body to the exact string stored in `item_versions.body_ref`. */
export function serializeNoteBody(body: NoteBody): string {
  return canonicalJson(body);
}

export function parseNoteBody(bodyRef: string): NoteBody {
  const parsed: unknown = JSON.parse(bodyRef);
  if (!isNoteBody(parsed)) throw new Error("body_ref does not contain a valid note body");
  return parsed;
}

/** BLAKE3 of the canonical content (item_versions.content_hash). */
export function hashNoteBody(body: NoteBody): { bodyRef: string; contentHash: string } {
  const bodyRef = serializeNoteBody(body);
  return { bodyRef, contentHash: blake3Hex(bodyRef) };
}

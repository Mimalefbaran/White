import { canonicalJson, type Json } from "./canonical.js";
import { blake3Hex } from "./hash.js";

/**
 * Canonical note format (cloud-first §14.2, §16.6 item 4):
 * ProseMirror JSON with stable block ids. Projections (Markdown, plain text)
 * are derived data and are added together with the features that need them.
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

export interface NoteBody {
  /** Body schema version (bump together with an upcaster when the shape changes). */
  schema: 1;
  title: string;
  /** A ProseMirror `doc` node. */
  doc: PMNode;
}

export const NOTE_BODY_SCHEMA = 1 as const;

/** Inline nodes never carry block ids. */
const INLINE_NODE_TYPES = new Set(["text", "hardBreak", "mathExpression"]);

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

export function isNoteBody(value: unknown): value is NoteBody {
  if (value === null || typeof value !== "object") return false;
  const b = value as Record<string, unknown>;
  return (
    b["schema"] === NOTE_BODY_SCHEMA &&
    typeof b["title"] === "string" &&
    isPMNode(b["doc"]) &&
    (b["doc"] as PMNode).type === "doc"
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

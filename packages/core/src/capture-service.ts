import {
  compareHlc,
  ensureBlockIds,
  hashNoteBody,
  isNoteBanner,
  isNotePageImageArray,
  isPMNode,
  parseNoteBody,
  NOTE_BODY_SCHEMA,
  type DomainEvent,
  type NoteBanner,
  type NoteBody,
  type NotePageImage,
  type NoteImageMediaType,
  type PMNode,
} from "@kos/domain";
import type { ServiceContext } from "./context.js";
import type { SearchService } from "./search-service.js";

export interface NoteInput {
  title: string;
  /** A ProseMirror `doc` node. */
  doc: PMNode;
  /** Freely positioned, locally rasterised page images. */
  images?: NotePageImage[];
  /** Legacy cover metadata accepted for existing persisted notes. */
  banner?: NoteBanner;
}

export interface NoteView {
  id: string;
  workspaceId: string;
  title: string;
  doc: PMNode;
  images: NotePageImage[];
  /** Legacy cover metadata, exposed only so the renderer can migrate it. */
  banner?: NoteBanner;
  versionId: string;
  contentHash: string;
  /** HLC of the head version. */
  updatedHlc: string;
}

export interface SaveResult {
  note: NoteView;
  /** False when the content equals the head version (no new version written). */
  changed: boolean;
}

export interface TrashNoteSummary {
  id: string;
  title: string;
  deletedHlc: string;
}

export interface NoteSummary {
  id: string;
  title: string;
  updatedHlc: string;
}

const MAX_TITLE_LENGTH = 1000;
const ACTOR_USER = "user";
const IMAGE_DATA_URL = /^data:(image\/(?:webp|png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/;
const IMAGE_BLOB_REF = /^blob:([0-9a-f]{64})$/;

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function encodeBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * Capture and editing of notes.
 *
 * Source is append-only (Day-One Contract #2): every edit is a new immutable
 * version; a save whose canonical content equals the head is a no-op, so
 * autosave never produces noise versions.
 */
const MAX_CACHED_IMAGE_SOURCE_CHARS = 64 * 1024 * 1024;

export class CaptureService {
  /** Reuses decoded-and-hashed image references across autosaves in this process. */
  private readonly imageSourceCache = new Map<string, string>();
  private imageSourceCacheChars = 0;

  constructor(private readonly ctx: ServiceContext, private readonly search: SearchService) {}

  createNote(input: NoteInput): NoteView {
    const body = this.normalise(input);
    const { bodyRef, contentHash } = hashNoteBody(body);
    const itemId = this.ctx.ids.newId();
    const versionId = this.ctx.ids.newId();
    const event = this.append({
      type: "item.created",
      payload: { itemId, kind: "note", version: { versionId, contentHash, bodyRef, parentVersionId: null } },
    });
    const note = this.viewFromBody(itemId, body, event.payload.version.versionId, contentHash, event.hlc, input);
    this.refreshSearchIndex(itemId);
    return note;
  }

  saveNote(itemId: string, input: NoteInput): SaveResult {
    const item = this.ctx.storage.getItem(itemId);
    if (!item || item.kind !== "note") throw new Error("Note not found: " + itemId);
    if (item.deletedHlc) throw new Error("Note is deleted: " + itemId);

    const body = this.normalise(input);
    const { bodyRef, contentHash } = hashNoteBody(body);
    const head = this.ctx.storage.getVersion(item.headVersionId);
    if (head && head.contentHash === contentHash) {
      this.refreshSearchIndex(itemId);
      return {
        note: this.viewFromBody(itemId, body, head.id, head.contentHash, head.hlc, input),
        changed: false,
      };
    }
    const event = this.append({
      type: "item.version_added",
      payload: {
        itemId,
        version: { versionId: this.ctx.ids.newId(), contentHash, bodyRef, parentVersionId: item.headVersionId },
      },
    });
    const note = this.viewFromBody(
      itemId, body, event.payload.version.versionId, contentHash, event.hlc, input,
    );
    this.refreshSearchIndex(itemId);
    return { note, changed: true };
  }

  /**
   * Soft-deletes a note by appending an item.deleted event. The source row and
   * immutable versions remain available for replication and a future restore
   * flow; physical purge is a separate, explicit crypto-shredding operation.
   */
  deleteNote(itemId: string): boolean {
    const item = this.ctx.storage.getItem(itemId);
    if (!item || item.kind !== "note") throw new Error("Note not found: " + itemId);
    if (item.deletedHlc) return false;
    this.append({ type: "item.deleted", payload: { itemId } });
    this.refreshSearchIndex(itemId);
    return true;
  }

  /** Restores a tombstoned note by appending a lifecycle event. */
  restoreNote(itemId: string): boolean {
    const item = this.ctx.storage.getItem(itemId);
    if (!item || item.kind !== "note") throw new Error("Note not found: " + itemId);
    if (!item.deletedHlc) return false;
    this.append({ type: "item.restored", payload: { itemId } });
    this.refreshSearchIndex(itemId);
    return true;
  }

  /** Deleted note titles for the Trash view, newest deletion first. */
  listTrashNotes(): TrashNoteSummary[] {
    return this.ctx.storage.listItems()
      .filter((item) => item.kind === "note" && item.deletedHlc !== null)
      .sort((a, b) => compareHlc(b.deletedHlc as string, a.deletedHlc as string))
      .flatMap((item) => {
        const version = this.ctx.storage.getVersion(item.headVersionId);
        if (!version) return [];
        return [{ id: item.id, title: parseNoteBody(version.bodyRef).title, deletedHlc: item.deletedHlc as string }];
      });
  }

  getNote(itemId: string): NoteView | undefined {
    const item = this.ctx.storage.getItem(itemId);
    if (!item || item.kind !== "note" || item.deletedHlc) return undefined;
    const head = this.ctx.storage.getVersion(item.headVersionId);
    if (!head) return undefined;
    const body = parseNoteBody(head.bodyRef);
    return {
      id: item.id,
      workspaceId: item.workspaceId,
      title: body.title,
      doc: body.doc,
      images: (body.images ?? []).map((image) => ({
        ...image,
        src: this.resolveImageSource(image.src),
      })),
      ...(body.banner
        ? { banner: { ...body.banner, src: this.resolveImageSource(body.banner.src) } }
        : {}),
      versionId: head.id,
      contentHash: head.contentHash,
      updatedHlc: head.hlc,
    };
  }

  /**
   * Builds the save response from the bytes already supplied by the renderer.
   * Do not read the just-written blob back from disk for every autosave.
   */
  private viewFromBody(
    itemId: string,
    body: NoteBody,
    versionId: string,
    contentHash: string,
    updatedHlc: string,
    input: NoteInput,
  ): NoteView {
    const sourceByImageId = new Map((input.images ?? []).map((image) => [image.id, image.src]));
    const images = (body.images ?? []).map((image) => {
      const originalSource = sourceByImageId.get(image.id);
      return {
        ...image,
        src: originalSource && !IMAGE_BLOB_REF.test(originalSource)
          ? originalSource
          : this.resolveImageSource(image.src),
      };
    });
    const banner = body.banner
      ? {
          ...body.banner,
          src: input.banner?.src && !IMAGE_BLOB_REF.test(input.banner.src)
            ? input.banner.src
            : this.resolveImageSource(body.banner.src),
        }
      : undefined;

    return {
      id: itemId,
      workspaceId: this.ctx.workspaceId,
      title: body.title,
      doc: body.doc,
      images,
      ...(banner ? { banner } : {}),
      versionId,
      contentHash,
      updatedHlc,
    };
  }

  /** Ids of live notes, oldest first. */
  listNoteIds(): string[] {
    return this.ctx.storage
      .listItems()
      .filter((i) => i.kind === "note" && !i.deletedHlc)
      .map((i) => i.id);
  }

  /** Lightweight live-note list for navigation; image blobs are not read. */
  listNoteSummaries(): NoteSummary[] {
    return this.ctx.storage.listItems().flatMap((item) => {
      if (item.kind !== "note" || item.deletedHlc) return [];
      const head = this.ctx.storage.getVersion(item.headVersionId);
      if (!head) return [];
      return [{
        id: item.id,
        title: parseNoteBody(head.bodyRef).title,
        updatedHlc: head.hlc,
      }];
    });
  }

  /* ---------------------------------------------------------------- */

  private refreshSearchIndex(itemId: string): void {
    try {
      this.search.syncNote(itemId);
    } catch (error) {
      // Derived-index failures must not turn an already committed note save into an apparent failure.
      console.warn("[search] Note save succeeded but its local index could not be updated:", itemId, error);
    }
  }

  private normalise(input: NoteInput): NoteBody {
    if (typeof input.title !== "string" || input.title.length > MAX_TITLE_LENGTH) {
      throw new Error("Invalid note title");
    }
    if (!isPMNode(input.doc) || input.doc.type !== "doc") throw new Error("Invalid note document");
    if (input.banner !== undefined && !isNoteBanner(input.banner)) throw new Error("Invalid note banner");
    if (input.images !== undefined && !isNotePageImageArray(input.images)) throw new Error("Invalid note page images");
    const images = input.images?.map((image) => ({
      ...image,
      src: this.storeImageSource(image.src),
    }));
    const banner = input.banner
      ? { ...input.banner, src: this.storeImageSource(input.banner.src) }
      : undefined;

    return {
      schema: NOTE_BODY_SCHEMA,
      title: input.title,
      doc: ensureBlockIds(input.doc, () => this.ctx.ids.newId()),
      ...(images && images.length > 0 ? { images } : {}),
      ...(banner ? { banner } : {}),
    };
  }

  /**
   * Moves image bytes out of immutable event/version JSON. A BLAKE3 key makes
   * repeated autosaves and identical images share the exact same blob.
   */
  private storeImageSource(src: string): string {
    const blobRef = IMAGE_BLOB_REF.exec(src);
    if (blobRef) {
      // Keep immutable blob references even when their payload is temporarily
      // missing. A damaged image must not make unrelated note edits unsavable.
      return src;
    }

    const cachedRef = this.imageSourceCache.get(src);
    if (cachedRef) {
      // Refresh LRU position without decoding base64 or hashing image bytes.
      this.imageSourceCache.delete(src);
      this.imageSourceCache.set(src, cachedRef);
      return cachedRef;
    }

    const match = IMAGE_DATA_URL.exec(src);
    if (!match) throw new Error("Unsupported note image source");
    const mediaType = match[1] as NoteImageMediaType;
    const encoded = match[2] as string;
    let bytes: Uint8Array;
    try {
      bytes = decodeBase64(encoded);
    } catch {
      throw new Error("Invalid base64 image data");
    }
    if (encodeBase64(bytes) !== encoded) throw new Error("Invalid base64 image data");

    const storedBlobRef = "blob:" + this.ctx.storage.putBlob(bytes, mediaType);
    this.cacheImageSource(src, storedBlobRef);
    return storedBlobRef;
  }

  private cacheImageSource(src: string, blobRef: string): void {
    // A bounded LRU avoids retaining every historical multi-megabyte data URL
    // while keeping the usual set of article images warm across autosaves.
    if (src.length > MAX_CACHED_IMAGE_SOURCE_CHARS) return;
    const previous = this.imageSourceCache.get(src);
    if (previous) {
      this.imageSourceCache.delete(src);
      this.imageSourceCache.set(src, blobRef);
      return;
    }
    while (
      this.imageSourceCache.size > 0 &&
      this.imageSourceCacheChars + src.length > MAX_CACHED_IMAGE_SOURCE_CHARS
    ) {
      const oldest = this.imageSourceCache.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.imageSourceCacheChars -= oldest.length;
      this.imageSourceCache.delete(oldest);
    }
    this.imageSourceCache.set(src, blobRef);
    this.imageSourceCacheChars += src.length;
  }

  /** Materialises blob references for the renderer while old inline notes remain readable. */
  private resolveImageSource(src: string): string {
    const match = IMAGE_BLOB_REF.exec(src);
    if (!match) return src;

    const hash = match[1] as string;
    try {
      const blob = this.ctx.storage.getBlob(hash);
      // Preserve the content-addressed reference so the renderer can show a
      // local broken-image state and a later restore can reuse the same hash.
      if (!blob) return src;
      return "data:" + blob.mediaType + ";base64," + encodeBase64(blob.bytes);
    } catch {
      // Missing files, unreadable files and hash/header failures are isolated
      // to this image instead of rejecting the whole note-open request.
      return src;
    }
  }

  private append(
    e: Pick<Extract<DomainEvent, { type: "item.created" }>, "type" | "payload">,
  ): Extract<DomainEvent, { type: "item.created" }>;
  private append(
    e: Pick<Extract<DomainEvent, { type: "item.version_added" }>, "type" | "payload">,
  ): Extract<DomainEvent, { type: "item.version_added" }>;
  private append(
    e: Pick<Extract<DomainEvent, { type: "item.deleted" }>, "type" | "payload">,
  ): Extract<DomainEvent, { type: "item.deleted" }>;
  private append(
    e: Pick<Extract<DomainEvent, { type: "item.restored" }>, "type" | "payload">,
  ): Extract<DomainEvent, { type: "item.restored" }>;
  private append(e: Pick<DomainEvent, "type" | "payload">): DomainEvent {
    const event = {
      eventId: this.ctx.ids.newId(),
      workspaceId: this.ctx.workspaceId,
      deviceId: this.ctx.deviceId,
      hlc: this.ctx.hlc.tick(),
      actor: ACTOR_USER,
      schemaVersion: 1,
      ...e,
    } as DomainEvent;
    this.ctx.storage.commit([event]);
    return event;
  }
}

import {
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
  type PMNode,
} from "@kos/domain";
import type { ServiceContext } from "./context.js";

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

const MAX_TITLE_LENGTH = 1000;
const ACTOR_USER = "user";

/**
 * Capture and editing of notes.
 *
 * Source is append-only (Day-One Contract #2): every edit is a new immutable
 * version; a save whose canonical content equals the head is a no-op, so
 * autosave never produces noise versions.
 */
export class CaptureService {
  constructor(private readonly ctx: ServiceContext) {}

  createNote(input: NoteInput): NoteView {
    const body = this.normalise(input);
    const { bodyRef, contentHash } = hashNoteBody(body);
    const itemId = this.ctx.ids.newId();
    const versionId = this.ctx.ids.newId();
    this.append({
      type: "item.created",
      payload: { itemId, kind: "note", version: { versionId, contentHash, bodyRef, parentVersionId: null } },
    });
    return this.requireNote(itemId);
  }

  saveNote(itemId: string, input: NoteInput): SaveResult {
    const item = this.ctx.storage.getItem(itemId);
    if (!item || item.kind !== "note") throw new Error("Note not found: " + itemId);
    if (item.deletedHlc) throw new Error("Note is deleted: " + itemId);

    const body = this.normalise(input);
    const { bodyRef, contentHash } = hashNoteBody(body);
    const head = this.ctx.storage.getVersion(item.headVersionId);
    if (head && head.contentHash === contentHash) {
      return { note: this.requireNote(itemId), changed: false };
    }
    this.append({
      type: "item.version_added",
      payload: {
        itemId,
        version: { versionId: this.ctx.ids.newId(), contentHash, bodyRef, parentVersionId: item.headVersionId },
      },
    });
    return { note: this.requireNote(itemId), changed: true };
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
      images: body.images ?? [],
      ...(body.banner ? { banner: body.banner } : {}),
      versionId: head.id,
      contentHash: head.contentHash,
      updatedHlc: head.hlc,
    };
  }

  /** Ids of live notes, oldest first. */
  listNoteIds(): string[] {
    return this.ctx.storage
      .listItems()
      .filter((i) => i.kind === "note" && !i.deletedHlc)
      .map((i) => i.id);
  }

  /* ---------------------------------------------------------------- */

  private normalise(input: NoteInput): NoteBody {
    if (typeof input.title !== "string" || input.title.length > MAX_TITLE_LENGTH) {
      throw new Error("Invalid note title");
    }
    if (!isPMNode(input.doc) || input.doc.type !== "doc") throw new Error("Invalid note document");
    if (input.banner !== undefined && !isNoteBanner(input.banner)) throw new Error("Invalid note banner");
    if (input.images !== undefined && !isNotePageImageArray(input.images)) throw new Error("Invalid note page images");
    return {
      schema: NOTE_BODY_SCHEMA,
      title: input.title,
      doc: ensureBlockIds(input.doc, () => this.ctx.ids.newId()),
      ...(input.images && input.images.length > 0 ? { images: input.images } : {}),
      ...(input.banner ? { banner: input.banner } : {}),
    };
  }

  private append(e: Pick<Extract<DomainEvent, { type: "item.created" | "item.version_added" }>, "type" | "payload">): void {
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
  }

  private requireNote(itemId: string): NoteView {
    const n = this.getNote(itemId);
    if (!n) throw new Error("Note vanished after write: " + itemId);
    return n;
  }
}

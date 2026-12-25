import { ipcMain, type IpcMainInvokeEvent, type WebContents } from "electron";
import type { Core } from "@kos/core";
import { IPC, type GalleryNoteDto, type NoteDto, type SaveNoteResponse } from "../../src/shared/ipc";
import { parseSaveRequest } from "./request-validation";
import { DESIGN_REFERENCE_NOTE } from "./seed";

/** The note shown on launch: the oldest live note (a fresh install gets the design's note). */
function openNote(core: Core): NoteDto {
  let ids = core.capture.listNoteIds();
  if (ids.length === 0) {
    core.capture.createNote(DESIGN_REFERENCE_NOTE);
    ids = core.capture.listNoteIds();
  }
  const note = core.capture.getNote(ids[0] as string);
  if (!note) throw new Error("The open note could not be read");
  return {
    id: note.id,
    title: note.title,
    doc: note.doc,
    images: note.images,
    ...(note.banner ? { banner: note.banner } : {}),
  };
}

/** Returns all live notes with their resolved image sources for the gallery. */
function listNotes(core: Core): GalleryNoteDto[] {
  return core.capture.listNoteIds().flatMap((id) => {
    const note = core.capture.getNote(id);
    if (!note) return [];
    const updatedAt = Number(note.updatedHlc.slice(0, 15));
    return [{
      id: note.id,
      title: note.title,
      images: note.images,
      updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0,
      ...(note.banner ? { banner: note.banner } : {}),
    }];
  });
}

/**
 * Registers the typed IPC surface. Only the main frame of the app's own window
 * may call it; anything else is refused.
 */
export function registerNoteIpc(core: Core, trustedContents: () => WebContents | undefined): void {
  const trusted = (e: IpcMainInvokeEvent): boolean => {
    const wc = trustedContents();
    return Boolean(wc) && e.sender === wc && e.senderFrame === wc?.mainFrame;
  };

  ipcMain.handle(IPC.openNote, (e): NoteDto => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    return openNote(core);
  });

  ipcMain.handle(IPC.listNotes, (e): GalleryNoteDto[] => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    return listNotes(core);
  });

  ipcMain.handle(IPC.saveNote, (e, raw: unknown): SaveNoteResponse => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    const req = parseSaveRequest(raw);
    const { changed } = core.capture.saveNote(req.id, {
      title: req.title,
      doc: req.doc,
      ...(req.images ? { images: req.images } : {}),
      ...(req.banner ? { banner: req.banner } : {}),
    });
    return { changed };
  });
}

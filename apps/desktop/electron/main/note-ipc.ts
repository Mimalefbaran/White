import { ipcMain, type IpcMainInvokeEvent, type WebContents } from "electron";
import type { Core } from "@kos/core";
import { IPC, type NoteDto, type SaveNoteResponse, type SearchNoteDto } from "../../src/shared/ipc";
import { parseNoteId, parseSaveRequest, parseSearchQuery } from "./request-validation";
import { DESIGN_REFERENCE_NOTE } from "./seed";

/** The note shown on launch: the oldest live note (a fresh install gets the design's note). */
function openNote(core: Core, noteId?: string): NoteDto {
  if (noteId !== undefined) {
    const selected = core.capture.getNote(noteId);
    if (!selected) throw new Error("The requested note could not be read");
    return {
      id: selected.id,
      title: selected.title,
      doc: selected.doc,
      images: selected.images,
      ...(selected.banner ? { banner: selected.banner } : {}),
    };
  }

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

/**
 * Registers the typed IPC surface. Only the main frame of the app's own window
 * may call it; anything else is refused.
 */
export function registerNoteIpc(core: Core, trustedContents: () => WebContents | undefined): void {
  const trusted = (e: IpcMainInvokeEvent): boolean => {
    const wc = trustedContents();
    return Boolean(wc) && e.sender === wc && e.senderFrame === wc?.mainFrame;
  };

  ipcMain.handle(IPC.openNote, (e, rawId?: unknown): NoteDto => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    const id = rawId === undefined ? undefined : parseNoteId(rawId);
    return openNote(core, id);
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

  ipcMain.handle(IPC.searchNotes, (e, rawQuery: unknown): SearchNoteDto[] => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    const query = parseSearchQuery(rawQuery);
    return core.capture.searchNotes(query).map((result) => ({
      id: result.id,
      title: result.title,
      excerpt: result.excerpt,
      matchCount: result.matchCount,
      updatedHlc: result.updatedHlc,
    }));
  });
}

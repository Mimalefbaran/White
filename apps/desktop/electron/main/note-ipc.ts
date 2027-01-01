import { ipcMain, type IpcMainInvokeEvent, type WebContents } from "electron";
import type { Core } from "@kos/core";
import { MAX_RECENT_SEARCHES, MAX_SEARCH_QUERY_LENGTH } from "@kos/domain/search";
import { IPC, type NoteDto, type SaveNoteResponse } from "../../src/shared/ipc";
import { parseSaveRequest } from "./request-validation";
import { DESIGN_REFERENCE_NOTE } from "./seed";

/** The note shown on launch: the oldest live note (a fresh install gets the design's note). */
function openNote(core: Core, requestedId?: string): NoteDto {
  let note = requestedId ? core.capture.getNote(requestedId) : undefined;
  if (requestedId && !note) throw new Error("The requested note is not available");
  if (!requestedId) {
    let ids = core.capture.listNoteIds();
    if (ids.length === 0) {
      core.capture.createNote(DESIGN_REFERENCE_NOTE);
      ids = core.capture.listNoteIds();
    }
    note = core.capture.getNote(ids[0] as string);
  }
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

  ipcMain.handle(IPC.openNote, (e, requestedId?: unknown): NoteDto => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    if (requestedId !== undefined && typeof requestedId !== "string") {
      throw new Error("Invalid note id");
    }
    return openNote(core, requestedId as string | undefined);
  });

  ipcMain.handle(IPC.createNote, (e) => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    const created = core.capture.createNote({
      title: "Untitled",
      doc: { type: "doc", content: [{ type: "paragraph" }] },
    });
    return { id: created.id, title: created.title, updatedHlc: created.updatedHlc };
  });

  ipcMain.handle(IPC.listNotes, (e) => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    return core.capture.listNoteSummaries();
  });

  ipcMain.handle(IPC.searchNotes, (e, rawQuery: unknown) => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    if (typeof rawQuery !== "string" || rawQuery.length > MAX_SEARCH_QUERY_LENGTH) throw new Error("Invalid search query");
    core.search.recordRecentSearch(rawQuery);
    return core.search.searchNotes(rawQuery, 25);
  });

  ipcMain.handle(IPC.searchHistoryGet, (e): string[] => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    return core.search.getRecentSearches();
  });

  ipcMain.handle(IPC.searchHistorySave, (e, rawQueries: unknown): void => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    if (!Array.isArray(rawQueries) || rawQueries.length > MAX_RECENT_SEARCHES ||
        !rawQueries.every((query) => typeof query === "string" && query.length <= MAX_SEARCH_QUERY_LENGTH)) {
      throw new Error("Invalid search history");
    }
    core.search.replaceRecentSearches(rawQueries as string[]);
  });

  ipcMain.handle(IPC.deleteNote, (e, noteId: unknown): boolean => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    if (typeof noteId !== "string" || noteId.length > 128) throw new Error("Invalid note id");
    return core.capture.deleteNote(noteId);
  });

  ipcMain.handle(IPC.listTrash, (e) => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    return core.capture.listTrashNotes();
  });

  ipcMain.handle(IPC.restoreNote, (e, noteId: unknown): boolean => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    if (typeof noteId !== "string" || noteId.length > 128) throw new Error("Invalid note id");
    return core.capture.restoreNote(noteId);
  });

  ipcMain.handle(IPC.replicationGetDiagnostics, (e) => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    return core.replication.getDiagnostics();
  });

  ipcMain.handle(IPC.replicationRetryPending, (e) => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    return core.replication.retryPending();
  });

  ipcMain.handle(IPC.replicationReviewRejected, (e, eventId: unknown, note?: unknown): void => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    if (typeof eventId !== "string" || eventId.trim().length === 0 || eventId.length > 128) {
      throw new Error("Invalid rejected event id");
    }
    if (note !== undefined && (typeof note !== "string" || note.length > 512)) {
      throw new Error("Invalid review note");
    }
    core.replication.markRejectedReviewed(eventId, note as string | undefined);
  });

  ipcMain.handle(IPC.replicationRecoverRejected, (e, sourceEventId: unknown, parentVersionId: unknown) => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    if (typeof sourceEventId !== "string" || sourceEventId.trim().length === 0 || sourceEventId.length > 128) {
      throw new Error("Invalid rejected event id");
    }
    if (typeof parentVersionId !== "string" || parentVersionId.trim().length === 0 || parentVersionId.length > 128) {
      throw new Error("Invalid recovery parent version id");
    }
    const event = core.replication.recoverRejectedVersion(sourceEventId, parentVersionId);
    if (event.type !== "item.version_recovered") throw new Error("Unexpected recovery event type");
    return { recoveryEventId: event.eventId, versionId: event.payload.version.versionId };
  });

  ipcMain.handle(IPC.replicationResolveRecovery, (e, sourceEventId: unknown, chosenRecoveryEventId: unknown, resolutionNote?: unknown) => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    if (typeof sourceEventId !== "string" || sourceEventId.trim().length === 0 || sourceEventId.length > 128) {
      throw new Error("Invalid rejected event id");
    }
    if (typeof chosenRecoveryEventId !== "string" || chosenRecoveryEventId.trim().length === 0 || chosenRecoveryEventId.length > 128) {
      throw new Error("Invalid recovery event id");
    }
    if (resolutionNote !== undefined && (typeof resolutionNote !== "string" || resolutionNote.length > 512)) {
      throw new Error("Invalid reconciliation note");
    }
    const event = core.replication.resolveRecoveryBranch(sourceEventId, chosenRecoveryEventId, resolutionNote as string | undefined);
    if (event.type !== "item.version_recovered") throw new Error("Unexpected resolution event type");
    return { resolutionEventId: event.eventId, versionId: event.payload.version.versionId };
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

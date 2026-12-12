import { ipcMain, type IpcMainInvokeEvent, type WebContents } from "electron";
import type { Core } from "@kos/core";
import {
  IPC,
  type NoteDto,
  type SaveNoteResponse,
  type CalendarEventDto,
  type SaveCalendarEventResponse,
} from "../../src/shared/ipc";
import {
  parseCreateCalendarEventRequest,
  parseDeleteCalendarEventRequest,
  parseSaveRequest,
  parseUpdateCalendarEventRequest,
} from "./request-validation";
import { DESIGN_REFERENCE_NOTE } from "./seed";

function openNote(core: Core): NoteDto {
  let ids = core.capture.listNoteIds();
  if (ids.length === 0) {
    core.capture.createNote(DESIGN_REFERENCE_NOTE);
    ids = core.capture.listNoteIds();
  }
  const note = core.capture.getNote(ids[0] as string);
  if (!note) throw new Error("The open note could not be read");
  return { id: note.id, title: note.title, doc: note.doc };
}

/** Registers the typed IPC surface. Only the main frame of the app's own window may call it. */
export function registerNoteIpc(core: Core, trustedContents: () => WebContents | undefined): void {
  const trusted = (e: IpcMainInvokeEvent): boolean => {
    const wc = trustedContents();
    return Boolean(wc) && e.sender === wc && e.senderFrame === wc?.mainFrame;
  };

  ipcMain.handle(IPC.openNote, (e): NoteDto => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    return openNote(core);
  });

  ipcMain.handle(IPC.saveNote, (e, raw: unknown): SaveNoteResponse => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    const req = parseSaveRequest(raw);
    const { changed } = core.capture.saveNote(req.id, { title: req.title, doc: req.doc });
    return { changed };
  });

  ipcMain.handle(IPC.listCalendarEvents, (e): CalendarEventDto[] => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    return core.calendar.listEvents();
  });

  ipcMain.handle(IPC.createCalendarEvent, (e, raw: unknown): CalendarEventDto => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    return core.calendar.createEvent(parseCreateCalendarEventRequest(raw));
  });

  ipcMain.handle(IPC.updateCalendarEvent, (e, raw: unknown): SaveCalendarEventResponse => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    const req = parseUpdateCalendarEventRequest(raw);
    return core.calendar.updateEvent(req.id, req.event);
  });

  ipcMain.handle(IPC.deleteCalendarEvent, (e, raw: unknown): void => {
    if (!trusted(e)) throw new Error("Untrusted sender");
    core.calendar.deleteEvent(parseDeleteCalendarEventRequest(raw));
  });
}

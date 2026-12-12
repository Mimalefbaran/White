import { contextBridge, ipcRenderer } from "electron";
import { IPC, type KosBridge } from "../../src/shared/ipc";

/** The only surface the renderer gets: a small, typed, promise-based API. */
const bridge: KosBridge = {
  openNote: () => ipcRenderer.invoke(IPC.openNote),
  saveNote: (request) => ipcRenderer.invoke(IPC.saveNote, request),
  listCalendarEvents: () => ipcRenderer.invoke(IPC.listCalendarEvents),
  createCalendarEvent: (event) => ipcRenderer.invoke(IPC.createCalendarEvent, event),
  updateCalendarEvent: (request) => ipcRenderer.invoke(IPC.updateCalendarEvent, request),
  deleteCalendarEvent: (id) => ipcRenderer.invoke(IPC.deleteCalendarEvent, id),
  onFlushRequest(handler) {
    const listener = () => handler();
    ipcRenderer.on(IPC.flushRequest, listener);
    return () => ipcRenderer.removeListener(IPC.flushRequest, listener);
  },
  flushDone: () => ipcRenderer.send(IPC.flushDone),
};

contextBridge.exposeInMainWorld("kos", bridge);

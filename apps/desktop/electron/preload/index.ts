import { contextBridge, ipcRenderer } from "electron";
import { IPC, type KosBridge } from "../../src/shared/ipc";

/** The only surface the renderer gets: a small, typed, promise-based API. */
const bridge: KosBridge = {
  openNote: (id) => ipcRenderer.invoke(IPC.openNote, id),
  saveNote: (request) => ipcRenderer.invoke(IPC.saveNote, request),
  searchNotes: (query) => ipcRenderer.invoke(IPC.searchNotes, query),
  security: {
    getStatus: () => ipcRenderer.invoke(IPC.securityStatus),
    setup: (masterPassword) => ipcRenderer.invoke(IPC.securitySetup, masterPassword),
    unlock: (masterPassword) => ipcRenderer.invoke(IPC.securityUnlock, masterPassword),
    recover: (recoveryKey, newMasterPassword) =>
      ipcRenderer.invoke(IPC.securityRecover, recoveryKey, newMasterPassword),
    startFreshWorkspace: () => ipcRenderer.invoke(IPC.securityFreshWorkspace),
  },
  onFlushRequest(handler) {
    const listener = () => handler();
    ipcRenderer.on(IPC.flushRequest, listener);
    return () => {
      ipcRenderer.removeListener(IPC.flushRequest, listener);
    };
  },
  flushDone: () => ipcRenderer.send(IPC.flushDone),
};

contextBridge.exposeInMainWorld("kos", bridge);

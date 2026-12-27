import { contextBridge, ipcRenderer } from "electron";
import { IPC, type KosBridge } from "../../src/shared/ipc";

/** The only surface the renderer gets: a small, typed, promise-based API. */
const bridge: KosBridge = {
  openNote: () => ipcRenderer.invoke(IPC.openNote),
  saveNote: (request) => ipcRenderer.invoke(IPC.saveNote, request),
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
  flushFailed: (message) => ipcRenderer.send(IPC.flushFailed, message),
};

contextBridge.exposeInMainWorld("kos", bridge);

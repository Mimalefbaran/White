import { contextBridge, ipcRenderer } from "electron";
import { IPC, type KosBridge } from "../../src/shared/ipc";

/** The only surface the renderer gets: a small, typed, promise-based API. */
const bridge: KosBridge = {
  paste: (plainText) => ipcRenderer.invoke(IPC.paste, plainText),
  openNote: () => ipcRenderer.invoke(IPC.openNote),
  saveNote: (request) => ipcRenderer.invoke(IPC.saveNote, request),
  calendar: {
    load: () => ipcRenderer.invoke(IPC.calendarLoad),
    save: (items) => ipcRenderer.invoke(IPC.calendarSave, items),
  },
  security: {
    getStatus: () => ipcRenderer.invoke(IPC.securityStatus),
    setup: (masterPassword) => ipcRenderer.invoke(IPC.securitySetup, masterPassword),
    unlock: (masterPassword) => ipcRenderer.invoke(IPC.securityUnlock, masterPassword),
    recover: (recoveryKey, newMasterPassword) =>
      ipcRenderer.invoke(IPC.securityRecover, recoveryKey, newMasterPassword),
    startFreshWorkspace: () => ipcRenderer.invoke(IPC.securityFreshWorkspace),
    lock: () => ipcRenderer.invoke(IPC.securityLock),
    getPreferences: () => ipcRenderer.invoke(IPC.securityGetPreferences),
    updatePreferences: (preferences) =>
      ipcRenderer.invoke(IPC.securityUpdatePreferences, preferences),
    changeMasterPassword: (currentPassword, newPassword) =>
      ipcRenderer.invoke(IPC.securityChangePassword, currentPassword, newPassword),
    rotateRecoveryKey: (currentPassword) =>
      ipcRenderer.invoke(IPC.securityRotateRecoveryKey, currentPassword),
    createBackup: () => ipcRenderer.invoke(IPC.securityCreateBackup),
    restoreBackup: (credentialType, credential) =>
      ipcRenderer.invoke(IPC.securityRestoreBackup, credentialType, credential),
    onLocked(handler) {
      const listener = () => handler();
      ipcRenderer.on(IPC.securityLocked, listener);
      return () => ipcRenderer.removeListener(IPC.securityLocked, listener);
    },
    onWorkspaceReload(handler) {
      const listener = () => handler();
      ipcRenderer.on(IPC.workspaceReload, listener);
      return () => ipcRenderer.removeListener(IPC.workspaceReload, listener);
    },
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

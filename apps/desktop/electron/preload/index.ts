import { contextBridge, ipcRenderer } from "electron";
import { IPC, type KosBridge } from "../../src/shared/ipc";

/** The only surface the renderer gets: a small, typed, promise-based API. */
const bridge: KosBridge = {
  paste: (plainText) => ipcRenderer.invoke(IPC.paste, plainText),
  openNote: (id) => ipcRenderer.invoke(IPC.openNote, id),
  saveNote: (request) => ipcRenderer.invoke(IPC.saveNote, request),
  searchNotes: (query) => ipcRenderer.invoke(IPC.searchNotes, query),
  browser: {
    navigate: (input) => ipcRenderer.invoke(IPC.browserNavigate, input),
    back: () => ipcRenderer.send(IPC.browserBack),
    forward: () => ipcRenderer.send(IPC.browserForward),
    reload: () => ipcRenderer.send(IPC.browserReload),
    stop: () => ipcRenderer.send(IPC.browserStop),
    setBounds: (bounds) => ipcRenderer.send(IPC.browserSetBounds, bounds),
    hide: () => ipcRenderer.send(IPC.browserHide),
    getState: () => ipcRenderer.invoke(IPC.browserGetState),
    onStateChange(handler) {
      const listener = (_event: unknown, state: Parameters<typeof handler>[0]) => handler(state);
      ipcRenderer.on(IPC.browserState, listener);
      return () => ipcRenderer.removeListener(IPC.browserState, listener);
    },
  },
  security: {
    getStatus: () => ipcRenderer.invoke(IPC.securityStatus),
    continueWithoutPassphrase: () => ipcRenderer.invoke(IPC.securityContinueWithoutPassphrase),
    setup: (masterPassword) => ipcRenderer.invoke(IPC.securitySetup, masterPassword),
    removePassphrase: (currentPassword) => ipcRenderer.invoke(IPC.securityRemovePassphrase, currentPassword),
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

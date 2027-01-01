import { contextBridge, ipcRenderer } from "electron";
import { IPC, type KosBridge } from "../../src/shared/ipc";

/** The only surface the renderer gets: a small, typed, promise-based API. */
const bridge: KosBridge = {
  paste: (plainText) => ipcRenderer.invoke(IPC.paste, plainText),
  openExternalUrl: (url) => ipcRenderer.invoke(IPC.openExternalUrl, url),
  openNote: (noteId) => ipcRenderer.invoke(IPC.openNote, noteId),
  createNote: () => ipcRenderer.invoke(IPC.createNote),
  listNotes: () => ipcRenderer.invoke(IPC.listNotes),
  searchNotes: (query) => ipcRenderer.invoke(IPC.searchNotes, query),
  getRecentSearches: () => ipcRenderer.invoke(IPC.searchHistoryGet),
  saveRecentSearches: (queries) => ipcRenderer.invoke(IPC.searchHistorySave, queries),
  saveNote: (request) => ipcRenderer.invoke(IPC.saveNote, request),
  deleteNote: (noteId) => ipcRenderer.invoke(IPC.deleteNote, noteId),
  listTrash: () => ipcRenderer.invoke(IPC.listTrash),
  restoreNote: (noteId) => ipcRenderer.invoke(IPC.restoreNote, noteId),
  replication: {
    getDiagnostics: () => ipcRenderer.invoke(IPC.replicationGetDiagnostics),
    retryPending: () => ipcRenderer.invoke(IPC.replicationRetryPending),
    markRejectedReviewed: (eventId, note) => ipcRenderer.invoke(IPC.replicationReviewRejected, eventId, note),
    recoverRejectedVersion: (sourceRejectedEventId, parentVersionId) =>
      ipcRenderer.invoke(IPC.replicationRecoverRejected, sourceRejectedEventId, parentVersionId),
    resolveRecoveryBranch: (sourceRejectedEventId, chosenRecoveryEventId, resolutionNote) =>
      ipcRenderer.invoke(IPC.replicationResolveRecovery, sourceRejectedEventId, chosenRecoveryEventId, resolutionNote),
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

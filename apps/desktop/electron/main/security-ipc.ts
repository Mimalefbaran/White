import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent, type OpenDialogOptions, type WebContents } from "electron";
import { existsSync, renameSync } from "node:fs";
import { basename, join } from "node:path";
import { randomBytes } from "node:crypto";
import type {
  BackupCredentialType,
  BackupCreateResponse,
  BackupRestoreResponse,
  SecurityPreferences,
  SecuritySetupResponse,
  SecurityStatus,
} from "../../src/shared/ipc";
import { IPC } from "../../src/shared/ipc";
import {
  changeMasterPassword,
  getWorkspaceSecurityPreferences,
  getWorkspaceSecurityStatus,
  recoverWorkspace,
  removeWorkspacePassphrase,
  rotateRecoveryKey,
  setupWorkspace,
  startFreshWorkspace,
  unlockWorkspace,
  updateWorkspaceSecurityPreferences,
} from "./workspace-security";
import {
  createEncryptedWorkspaceBackup,
  extractAndVerifyWorkspaceBackup,
  removeExtractedWorkspaceBackup,
} from "./workspace-backup";

export interface SecurityIpcOptions {
  workspaceDir: string;
  trustedContents: () => WebContents | undefined;
  isWorkspaceUnlocked: () => boolean;
  onWorkspaceUnlocked: (databaseKey: Buffer | undefined) => void;
  flushWorkspace: () => Promise<void>;
  deactivateWorkspace: () => void;
  copyDatabaseKey: () => Buffer | undefined;
  notifyWorkspaceLocked: () => void;
  notifyWorkspaceReload: () => void;
}

/** Security operations are available only to the main frame of the app window. */
export function registerSecurityIpc(options: SecurityIpcOptions): void {
  const channels = [
    IPC.securityStatus,
    IPC.securityContinueWithoutPassphrase,
    IPC.securitySetup,
    IPC.securityUnlock,
    IPC.securityFreshWorkspace,
    IPC.securityRecover,
    IPC.securityRemovePassphrase,
    IPC.securityGetPreferences,
    IPC.securityUpdatePreferences,
    IPC.securityChangePassword,
    IPC.securityRotateRecoveryKey,
    IPC.securityLock,
    IPC.securityCreateBackup,
    IPC.securityRestoreBackup,
  ] as const;
  const seenChannels = new Set<string>();
  for (const channel of channels) {
    if (typeof channel !== "string" || channel.length === 0) {
      throw new Error("A security IPC channel is missing from the shared IPC contract.");
    }
    if (seenChannels.has(channel)) {
      throw new Error("A security IPC channel is registered more than once: " + channel);
    }
    seenChannels.add(channel);
  }

  let securityOperationInProgress = false;
  const trusted = (event: IpcMainInvokeEvent): boolean => {
    const contents = options.trustedContents();
    return Boolean(contents) && event.sender === contents && event.senderFrame === contents?.mainFrame;
  };
  const requireUnlocked = () => {
    if (!options.isWorkspaceUnlocked()) throw new Error("Unlock the workspace to change security settings.");
  };
  const withOperation = async <T>(operation: () => Promise<T> | T): Promise<T> => {
    if (securityOperationInProgress) throw new Error("A security operation is already in progress.");
    securityOperationInProgress = true;
    try {
      return await operation();
    } finally {
      securityOperationInProgress = false;
    }
  };

  ipcMain.handle(IPC.securityStatus, (event): SecurityStatus => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    return getWorkspaceSecurityStatus(options.workspaceDir, options.isWorkspaceUnlocked());
  });

  ipcMain.handle(IPC.securityContinueWithoutPassphrase, (event): void => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    if (options.isWorkspaceUnlocked()) return;
    const status = getWorkspaceSecurityStatus(options.workspaceDir);
    if (status.state !== "unprotected") {
      throw new Error("This workspace already has passphrase protection configured.");
    }
    options.onWorkspaceUnlocked(undefined);
  });

  ipcMain.handle(IPC.securitySetup, async (event, rawPassword: unknown): Promise<SecuritySetupResponse> => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    if (typeof rawPassword !== "string") throw new Error("Enter a master passphrase.");
    const alreadyUnlocked = options.isWorkspaceUnlocked();
    if (getWorkspaceSecurityStatus(options.workspaceDir).state !== "unprotected") {
      throw new Error("Workspace security is already configured. Unlock or recover it instead.");
    }

    return withOperation(async () => {
      let workspaceClosed = false;
      if (alreadyUnlocked) {
        await options.flushWorkspace();
        options.deactivateWorkspace();
        workspaceClosed = true;
      }
      try {
        const result = await setupWorkspace(options.workspaceDir, rawPassword);
        try {
          options.onWorkspaceUnlocked(result.databaseKey);
          return { recoveryKey: result.recoveryKey };
        } finally {
          result.databaseKey.fill(0);
        }
      } catch (error) {
        if (workspaceClosed && getWorkspaceSecurityStatus(options.workspaceDir).state === "unprotected") {
          options.onWorkspaceUnlocked(undefined);
        }
        throw error;
      }
    });
  });

  ipcMain.handle(IPC.securityUnlock, async (event, rawPassword: unknown): Promise<void> => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    if (options.isWorkspaceUnlocked()) return;
    if (typeof rawPassword !== "string") throw new Error("Enter your master passphrase.");

    await withOperation(async () => {
      const databaseKey = await unlockWorkspace(options.workspaceDir, rawPassword);
      try {
        options.onWorkspaceUnlocked(databaseKey);
      } finally {
        databaseKey.fill(0);
      }
    });
  });

  ipcMain.handle(IPC.securityFreshWorkspace, (event): void => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    if (options.isWorkspaceUnlocked()) throw new Error("Lock the current workspace before creating another.");
    if (securityOperationInProgress) throw new Error("A security operation is already in progress.");

    securityOperationInProgress = true;
    try {
      startFreshWorkspace(options.workspaceDir);
    } finally {
      securityOperationInProgress = false;
    }
  });

  ipcMain.handle(
    IPC.securityRecover,
    async (event, rawRecoveryKey: unknown, rawNewPassword: unknown): Promise<void> => {
      if (!trusted(event)) throw new Error("Untrusted sender");
      if (options.isWorkspaceUnlocked()) return;
      if (typeof rawRecoveryKey !== "string" || typeof rawNewPassword !== "string") {
        throw new Error("Enter your Recovery Key and a new master passphrase.");
      }

      await withOperation(async () => {
        const databaseKey = await recoverWorkspace(
          options.workspaceDir,
          rawRecoveryKey,
          rawNewPassword,
        );
        try {
          options.onWorkspaceUnlocked(databaseKey);
        } finally {
          databaseKey.fill(0);
        }
      });
    },
  );

  ipcMain.handle(IPC.securityRemovePassphrase, async (event, rawPassword: unknown): Promise<void> => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    requireUnlocked();
    if (typeof rawPassword !== "string") throw new Error("Enter your current master passphrase.");

    await withOperation(async () => {
      await options.flushWorkspace();
      const activeKey = options.copyDatabaseKey();
      options.deactivateWorkspace();
      try {
        await removeWorkspacePassphrase(options.workspaceDir, rawPassword);
        options.onWorkspaceUnlocked(undefined);
        options.notifyWorkspaceReload();
      } catch (error) {
        if (activeKey) options.onWorkspaceUnlocked(activeKey);
        throw error;
      } finally {
        activeKey?.fill(0);
      }
    });
  });

  ipcMain.handle(IPC.securityGetPreferences, (event): SecurityPreferences => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    requireUnlocked();
    return getWorkspaceSecurityPreferences(options.workspaceDir);
  });

  ipcMain.handle(
    IPC.securityUpdatePreferences,
    (event, rawPreferences: unknown): SecurityPreferences => {
      if (!trusted(event)) throw new Error("Untrusted sender");
      requireUnlocked();
      if (
        typeof rawPreferences !== "object" ||
        rawPreferences === null ||
        !("autoLockMinutes" in rawPreferences) ||
        typeof rawPreferences.autoLockMinutes !== "number"
      ) {
        throw new Error("The security preferences are invalid.");
      }
      const preferences = { autoLockMinutes: rawPreferences.autoLockMinutes };
      updateWorkspaceSecurityPreferences(options.workspaceDir, preferences);
      return { ...preferences, passphraseEnabled: true };
    },
  );

  ipcMain.handle(
    IPC.securityChangePassword,
    async (event, rawCurrent: unknown, rawNext: unknown): Promise<void> => {
      if (!trusted(event)) throw new Error("Untrusted sender");
      requireUnlocked();
      if (typeof rawCurrent !== "string" || typeof rawNext !== "string") {
        throw new Error("Enter your current and new master passphrases.");
      }
      await withOperation(() => changeMasterPassword(options.workspaceDir, rawCurrent, rawNext));
    },
  );

  ipcMain.handle(
    IPC.securityRotateRecoveryKey,
    async (event, rawPassword: unknown): Promise<{ recoveryKey: string }> => {
      if (!trusted(event)) throw new Error("Untrusted sender");
      requireUnlocked();
      if (typeof rawPassword !== "string") throw new Error("Enter your current master passphrase.");
      return withOperation(async () => ({
        recoveryKey: await rotateRecoveryKey(options.workspaceDir, rawPassword),
      }));
    },
  );

  ipcMain.handle(IPC.securityLock, async (event): Promise<void> => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    requireUnlocked();
    await withOperation(async () => {
      await options.flushWorkspace();
      options.deactivateWorkspace();
      options.notifyWorkspaceLocked();
    });
  });

  ipcMain.handle(
    IPC.securityCreateBackup,
    async (event): Promise<BackupCreateResponse> => {
      if (!trusted(event)) throw new Error("Untrusted sender");
      requireUnlocked();
      const contents = options.trustedContents();
      if (!contents) throw new Error("The workspace window is not available.");

      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const defaultPath = join(app.getPath("documents"), "White-Workspace-" + timestamp + ".wbackup");
      const saveOptions = {
        title: "Create encrypted White backup",
        defaultPath,
        buttonLabel: "Create backup",
        filters: [{ name: "White encrypted workspace", extensions: ["wbackup"] }],
      };
      const owner = BrowserWindow.fromWebContents(contents);
      const selected = owner
        ? await dialog.showSaveDialog(owner, saveOptions)
        : await dialog.showSaveDialog(saveOptions);
      if (selected.canceled || !selected.filePath) return { cancelled: true };

      return withOperation(async () => {
        const activeKey = options.copyDatabaseKey();
        if (!activeKey) throw new Error("The workspace encryption key is unavailable.");
        let workspaceClosed = false;
        try {
          await options.flushWorkspace();
          options.deactivateWorkspace();
          workspaceClosed = true;
          const fileName = await createEncryptedWorkspaceBackup(options.workspaceDir, selected.filePath);
          options.onWorkspaceUnlocked(activeKey);
          workspaceClosed = false;
          return { cancelled: false, fileName };
        } catch (error) {
          if (workspaceClosed) {
            options.onWorkspaceUnlocked(activeKey);
          }
          throw error;
        } finally {
          activeKey.fill(0);
        }
      });
    },
  );

  ipcMain.handle(
    IPC.securityRestoreBackup,
    async (
      event,
      rawCredentialType: unknown,
      rawCredential: unknown,
    ): Promise<BackupRestoreResponse> => {
      if (!trusted(event)) throw new Error("Untrusted sender");
      requireUnlocked();
      const credentialType = rawCredentialType as BackupCredentialType;
      if (credentialType !== "password" && credentialType !== "recovery") {
        throw new Error("Choose a valid backup credential type.");
      }
      if (typeof rawCredential !== "string" || rawCredential.length === 0 || rawCredential.length > 1024) {
        throw new Error("Enter the passphrase or Recovery Key for this backup.");
      }
      const contents = options.trustedContents();
      if (!contents) throw new Error("The workspace window is not available.");
      const openOptions: OpenDialogOptions = {
        title: "Restore encrypted White backup",
        buttonLabel: "Verify and restore",
        properties: ["openFile"],
        filters: [{ name: "White encrypted workspace", extensions: ["wbackup"] }],
      };
      const owner = BrowserWindow.fromWebContents(contents);
      const selected = owner
        ? await dialog.showOpenDialog(owner, openOptions)
        : await dialog.showOpenDialog(openOptions);
      if (selected.canceled || !selected.filePaths[0]) return { cancelled: true };

      return withOperation(async () => {
        const currentKey = options.copyDatabaseKey();
        if (!currentKey) throw new Error("The current workspace encryption key is unavailable.");
        let extracted: Awaited<ReturnType<typeof extractAndVerifyWorkspaceBackup>>;
        try {
          extracted = await extractAndVerifyWorkspaceBackup(
            options.workspaceDir,
            selected.filePaths[0]!,
            credentialType,
            rawCredential,
          );
        } catch (error) {
          currentKey.fill(0);
          throw error;
        }
        const archiveDir = options.workspaceDir + ".pre-restore-" +
          Date.now().toString(36) + "-" + randomBytes(6).toString("hex");
        let currentWorkspaceArchived = false;
        let newWorkspaceInstalled = false;
        try {
          await options.flushWorkspace();
          options.deactivateWorkspace();
          renameSync(options.workspaceDir, archiveDir);
          currentWorkspaceArchived = true;
          renameSync(extracted.stagingDir, options.workspaceDir);
          newWorkspaceInstalled = true;
          options.onWorkspaceUnlocked(extracted.databaseKey);
          options.notifyWorkspaceReload();
          return { cancelled: false, archivedWorkspace: basename(archiveDir) };
        } catch (error) {
          if (newWorkspaceInstalled && existsSync(options.workspaceDir)) {
            const rejectedDir = options.workspaceDir + ".rejected-restore-" + randomBytes(6).toString("hex");
            renameSync(options.workspaceDir, rejectedDir);
          }
          if (currentWorkspaceArchived && existsSync(archiveDir)) {
            renameSync(archiveDir, options.workspaceDir);
          }
          try {
            options.onWorkspaceUnlocked(currentKey);
            options.notifyWorkspaceReload();
          } catch {
            options.notifyWorkspaceLocked();
          }
          throw error;
        } finally {
          currentKey.fill(0);
          extracted.databaseKey.fill(0);
          removeExtractedWorkspaceBackup(extracted.stagingDir);
        }
      });
    },
  );
}

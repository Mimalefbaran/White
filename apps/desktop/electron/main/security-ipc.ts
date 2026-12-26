import { ipcMain, type IpcMainInvokeEvent, type WebContents } from "electron";
import type { SecuritySetupResponse, SecurityStatus } from "../../src/shared/ipc";
import { IPC } from "../../src/shared/ipc";
import {
  getWorkspaceSecurityStatus,
  recoverWorkspace,
  setupWorkspace,
  startFreshWorkspace,
  unlockWorkspace,
} from "./workspace-security";

export interface SecurityIpcOptions {
  workspaceDir: string;
  trustedContents: () => WebContents | undefined;
  isWorkspaceUnlocked: () => boolean;
  onWorkspaceUnlocked: (databaseKey: Buffer) => void;
}

/** Security operations are available only to the main frame of the app window. */
export function registerSecurityIpc(options: SecurityIpcOptions): void {
  let securityOperationInProgress = false;
  const trusted = (event: IpcMainInvokeEvent): boolean => {
    const contents = options.trustedContents();
    return Boolean(contents) && event.sender === contents && event.senderFrame === contents?.mainFrame;
  };

  ipcMain.handle(IPC.securityStatus, (event): SecurityStatus => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    return getWorkspaceSecurityStatus(options.workspaceDir, options.isWorkspaceUnlocked());
  });

  ipcMain.handle(IPC.securitySetup, async (event, rawPassword: unknown): Promise<SecuritySetupResponse> => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    if (options.isWorkspaceUnlocked()) throw new Error("The workspace is already unlocked.");
    if (securityOperationInProgress) throw new Error("A security operation is already in progress.");
    if (typeof rawPassword !== "string") throw new Error("Enter a master passphrase.");

    securityOperationInProgress = true;
    try {
      const result = await setupWorkspace(options.workspaceDir, rawPassword);
      try {
        options.onWorkspaceUnlocked(result.databaseKey);
        return { recoveryKey: result.recoveryKey };
      } finally {
        result.databaseKey.fill(0);
      }
    } finally {
      securityOperationInProgress = false;
    }
  });

  ipcMain.handle(IPC.securityUnlock, async (event, rawPassword: unknown): Promise<void> => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    if (options.isWorkspaceUnlocked()) return;
    if (securityOperationInProgress) throw new Error("A security operation is already in progress.");
    if (typeof rawPassword !== "string") throw new Error("Enter your master passphrase.");

    securityOperationInProgress = true;
    try {
      const databaseKey = await unlockWorkspace(options.workspaceDir, rawPassword);
      try {
        options.onWorkspaceUnlocked(databaseKey);
      } finally {
        databaseKey.fill(0);
      }
    } finally {
      securityOperationInProgress = false;
    }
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
      if (securityOperationInProgress) throw new Error("A security operation is already in progress.");
      if (typeof rawRecoveryKey !== "string" || typeof rawNewPassword !== "string") {
        throw new Error("Enter your Recovery Key and a new master passphrase.");
      }

      securityOperationInProgress = true;
      try {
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
      } finally {
        securityOperationInProgress = false;
      }
    },
  );
}

import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SqliteStorage } from "@kos/adapters-desktop";
import {
  changeMasterPassword,
  getWorkspaceSecurityPreferences,
  getWorkspaceSecurityStatus,
  recoverWorkspace,
  removeWorkspacePassphrase,
  rotateRecoveryKey,
  setupWorkspace,
  unlockWorkspace,
  updateWorkspaceSecurityPreferences,
} from "./workspace-security.js";

const MASTER = "correct horse battery staple";
const NEXT = "a different correct horse battery staple";

describe("workspace security management", () => {
  let tempDir: string;
  let workspaceDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "kos-security-management-"));
    workspaceDir = join(tempDir, "workspace");
    mkdirSync(join(workspaceDir, "snapshots"), { recursive: true });
  });

  afterEach(() => rmSync(tempDir, { recursive: true, force: true }));

  it("changes the master passphrase without rewriting the encrypted database", async () => {
    const setup = await setupWorkspace(workspaceDir, MASTER);
    try {
      const storage = SqliteStorage.open({
        path: join(workspaceDir, "core.db"),
        snapshotDir: join(workspaceDir, "snapshots"),
        encryptionKey: setup.databaseKey,
      });
      storage.writeMeta("passphrase-test", "database pages stay unchanged");
      storage.close();
      const encryptedBefore = readFileSync(join(workspaceDir, "core.db"));

      await expect(changeMasterPassword(workspaceDir, "incorrect current password", NEXT))
        .rejects.toThrow(/incorrect/);
      expect(readFileSync(join(workspaceDir, "core.db"))).toEqual(encryptedBefore);

      await changeMasterPassword(workspaceDir, MASTER, NEXT);
      expect(readFileSync(join(workspaceDir, "core.db"))).toEqual(encryptedBefore);
      await expect(unlockWorkspace(workspaceDir, MASTER)).rejects.toThrow(/incorrect/);

      const nextKey = await unlockWorkspace(workspaceDir, NEXT);
      try {
        const reopened = SqliteStorage.open({
          path: join(workspaceDir, "core.db"),
          snapshotDir: join(workspaceDir, "snapshots"),
          encryptionKey: nextKey,
        });
        expect(reopened.readMeta("passphrase-test")).toBe("database pages stay unchanged");
        reopened.close();
      } finally {
        nextKey.fill(0);
      }
    } finally {
      setup.databaseKey.fill(0);
    }
  });

  it("rotates the Recovery Key and invalidates the previous key", async () => {
    const setup = await setupWorkspace(workspaceDir, MASTER);
    try {
      const nextRecoveryKey = await rotateRecoveryKey(workspaceDir, MASTER);
      expect(nextRecoveryKey).not.toBe(setup.recoveryKey);
      expect(nextRecoveryKey).toMatch(/^[0-9A-F]{4}(-[0-9A-F]{4}){11}$/);
      await expect(recoverWorkspace(workspaceDir, setup.recoveryKey, NEXT))
        .rejects.toThrow(/incorrect/);

      const recoveredKey = await recoverWorkspace(workspaceDir, nextRecoveryKey, NEXT);
      try {
        const reopened = SqliteStorage.open({
          path: join(workspaceDir, "core.db"),
          snapshotDir: join(workspaceDir, "snapshots"),
          encryptionKey: recoveredKey,
        });
        reopened.writeMeta("rotation-test", "still the same encrypted workspace");
        reopened.close();
      } finally {
        recoveredKey.fill(0);
      }

      await expect(unlockWorkspace(workspaceDir, MASTER)).rejects.toThrow(/incorrect/);
      const nextPasswordKey = await unlockWorkspace(workspaceDir, NEXT);
      nextPasswordKey.fill(0);
    } finally {
      setup.databaseKey.fill(0);
    }
  }, 15_000);

  it("removes passphrase protection while preserving the workspace and encrypted snapshots", async () => {
    const setup = await setupWorkspace(workspaceDir, MASTER);
    try {
      const databasePath = join(workspaceDir, "core.db");
      const snapshotPath = join(workspaceDir, "snapshots", "before-disable.db");
      const storage = SqliteStorage.open({
        path: databasePath,
        snapshotDir: join(workspaceDir, "snapshots"),
        encryptionKey: setup.databaseKey,
      });
      storage.writeMeta("passphrase-removal", "notes survive without the passphrase");
      storage.close();
      copyFileSync(databasePath, snapshotPath);

      await expect(removeWorkspacePassphrase(workspaceDir, "incorrect current passphrase"))
        .rejects.toThrow(/incorrect/);
      expect(getWorkspaceSecurityStatus(workspaceDir).state).toBe("locked");

      await removeWorkspacePassphrase(workspaceDir, MASTER);
      expect(getWorkspaceSecurityStatus(workspaceDir).state).toBe("unprotected");
      expect(getWorkspaceSecurityPreferences(workspaceDir)).toEqual({
        passphraseEnabled: false,
        autoLockMinutes: 0,
      });

      const plaintext = SqliteStorage.open({
        path: databasePath,
        snapshotDir: join(workspaceDir, "snapshots"),
      });
      expect(plaintext.readMeta("passphrase-removal")).toBe("notes survive without the passphrase");
      plaintext.close();

      const snapshot = SqliteStorage.open({
        path: snapshotPath,
        snapshotDir: join(workspaceDir, "snapshots"),
      });
      expect(snapshot.readMeta("passphrase-removal")).toBe("notes survive without the passphrase");
      snapshot.close();
    } finally {
      setup.databaseKey.fill(0);
    }
  }, 15_000);

  it("persists only supported automatic-lock intervals", async () => {
    const setup = await setupWorkspace(workspaceDir, MASTER);
    try {
      expect(getWorkspaceSecurityPreferences(workspaceDir)).toEqual({ passphraseEnabled: true, autoLockMinutes: 5 });
      updateWorkspaceSecurityPreferences(workspaceDir, { autoLockMinutes: 15 });
      expect(getWorkspaceSecurityPreferences(workspaceDir)).toEqual({ passphraseEnabled: true, autoLockMinutes: 15 });
      expect(() => updateWorkspaceSecurityPreferences(workspaceDir, { autoLockMinutes: 2 }))
        .toThrow(/interval/);
      expect(getWorkspaceSecurityPreferences(workspaceDir)).toEqual({ passphraseEnabled: true, autoLockMinutes: 15 });
    } finally {
      setup.databaseKey.fill(0);
    }
  });
});

import { copyFileSync, mkdtempSync, readFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { SqliteStorage } from "@kos/adapters-desktop";
import {
  getWorkspaceSecurityPreferences,
  getWorkspaceSecurityStatus,
  recoverWorkspace,
  setupWorkspace,
  unlockWorkspace,
} from "./workspace-security.js";

const MASTER_PASSWORD = "correct horse battery staple";
const NEW_PASSWORD = "a different correct horse battery staple";

describe("workspace encryption and recovery", () => {
  let tempDir: string;
  let workspaceDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "kos-security-"));
    workspaceDir = join(tempDir, "workspace");
    mkdirSync(workspaceDir, { recursive: true });
  });

  afterEach(() => rmSync(tempDir, { recursive: true, force: true }));

  function createLegacyWorkspace(): void {
    mkdirSync(join(workspaceDir, "snapshots"), { recursive: true });
    const storage = SqliteStorage.open({
      path: join(workspaceDir, "core.db"),
      snapshotDir: join(workspaceDir, "snapshots"),
    });
    storage.writeMeta("legacy-record", "preserve this user data");
    storage.close();
    copyFileSync(
      join(workspaceDir, "core.db"),
      join(workspaceDir, "snapshots", "legacy-pre-migration.db"),
    );
  }

  it("opens a fresh workspace without passphrase protection by default", () => {
    expect(getWorkspaceSecurityStatus(workspaceDir)).toEqual({
      state: "unprotected",
      hasExistingWorkspace: false,
    });
    expect(getWorkspaceSecurityPreferences(workspaceDir)).toEqual({
      passphraseEnabled: false,
      autoLockMinutes: 0,
    });
  });

  it("encrypts an existing plaintext workspace without losing its contents", async () => {
    createLegacyWorkspace();
    expect(getWorkspaceSecurityStatus(workspaceDir)).toEqual({
      state: "unprotected",
      hasExistingWorkspace: true,
    });

    const setup = await setupWorkspace(workspaceDir, MASTER_PASSWORD);
    try {
      expect(setup.recoveryKey).toMatch(/^[0-9A-F]{4}(-[0-9A-F]{4}){11}$/);
      expect(getWorkspaceSecurityStatus(workspaceDir).state).toBe("locked");

      const vaultText = readFileSync(join(workspaceDir, "security.json"), "utf8");
      expect(vaultText).not.toContain(setup.recoveryKey);
      expect(vaultText).not.toContain(MASTER_PASSWORD);
      expect(vaultText).not.toContain(setup.databaseKey.toString("hex"));

      const dbPath = join(workspaceDir, "core.db");
      const snapshotPath = join(workspaceDir, "snapshots", "legacy-pre-migration.db");
      expect(() => SqliteStorage.open({
        path: snapshotPath,
        snapshotDir: join(workspaceDir, "snapshots"),
      })).toThrow();
      const snapshot = SqliteStorage.open({
        path: snapshotPath,
        snapshotDir: join(workspaceDir, "snapshots"),
        encryptionKey: setup.databaseKey,
      });
      expect(snapshot.readMeta("legacy-record")).toBe("preserve this user data");
      snapshot.close();

      const unkeyed = new Database(dbPath);
      try {
        expect(() => unkeyed.prepare("SELECT value FROM meta WHERE key = 'legacy-record'").get()).toThrow();
      } finally {
        unkeyed.close();
      }

      const storage = SqliteStorage.open({
        path: dbPath,
        snapshotDir: join(workspaceDir, "snapshots"),
        encryptionKey: setup.databaseKey,
      });
      expect(storage.readMeta("legacy-record")).toBe("preserve this user data");
      storage.close();

      await expect(unlockWorkspace(workspaceDir, "this is the wrong passphrase")).rejects.toThrow(/incorrect/);
      const unlockedKey = await unlockWorkspace(workspaceDir, MASTER_PASSWORD);
      try {
        const reopened = SqliteStorage.open({
          path: dbPath,
          snapshotDir: join(workspaceDir, "snapshots"),
          encryptionKey: unlockedKey,
        });
        expect(reopened.readMeta("legacy-record")).toBe("preserve this user data");
        reopened.close();
      } finally {
        unlockedKey.fill(0);
      }
    } finally {
      setup.databaseKey.fill(0);
    }
  });

  it("creates an encrypted workspace and supports recovery after the master passphrase is forgotten", async () => {
    const setup = await setupWorkspace(workspaceDir, MASTER_PASSWORD);
    try {
      expect(getWorkspaceSecurityStatus(workspaceDir).hasExistingWorkspace).toBe(true);
      await expect(unlockWorkspace(workspaceDir, "forgotten passphrase")).rejects.toThrow(/incorrect/);

      const recoveredKey = await recoverWorkspace(workspaceDir, setup.recoveryKey, NEW_PASSWORD);
      try {
        const storage = SqliteStorage.open({
          path: join(workspaceDir, "core.db"),
          snapshotDir: join(workspaceDir, "snapshots"),
          encryptionKey: recoveredKey,
        });
        storage.writeMeta("after-recovery", "the workspace is still intact");
        storage.close();
      } finally {
        recoveredKey.fill(0);
      }

      await expect(unlockWorkspace(workspaceDir, MASTER_PASSWORD)).rejects.toThrow(/incorrect/);
      const newPasswordKey = await unlockWorkspace(workspaceDir, NEW_PASSWORD);
      newPasswordKey.fill(0);

      // The recovery key remains a second independent way to unwrap the same
      // database key, even after the master passphrase has been changed.
      const secondRecoveryKey = await recoverWorkspace(workspaceDir, setup.recoveryKey, "yet another safe passphrase");
      secondRecoveryKey.fill(0);
      const finalKey = await unlockWorkspace(workspaceDir, "yet another safe passphrase");
      try {
        const storage = SqliteStorage.open({
          path: join(workspaceDir, "core.db"),
          snapshotDir: join(workspaceDir, "snapshots"),
          encryptionKey: finalKey,
        });
        expect(storage.readMeta("after-recovery")).toBe("the workspace is still intact");
        storage.close();
      } finally {
        finalKey.fill(0);
      }
    } finally {
      setup.databaseKey.fill(0);
    }
  }, 15_000);

  it("can resume a setup interrupted after the key vault was written", async () => {
    const setup = await setupWorkspace(workspaceDir, MASTER_PASSWORD);
    try {
      const manifestPath = join(workspaceDir, "security.json");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { state: string };
      manifest.state = "pending";
      const { writeFileSync, chmodSync } = await import("node:fs");
      writeFileSync(manifestPath, JSON.stringify(manifest), { mode: 0o600 });
      chmodSync(manifestPath, 0o600);

      const key = await unlockWorkspace(workspaceDir, MASTER_PASSWORD);
      key.fill(0);
      const repaired = JSON.parse(readFileSync(manifestPath, "utf8")) as { state: string };
      expect(repaired.state).toBe("ready");
    } finally {
      setup.databaseKey.fill(0);
    }
  });

  it("rejects malformed recovery keys and short master passphrases", async () => {
    await expect(setupWorkspace(workspaceDir, "short")).rejects.toThrow(/12 and 1024/);
    const setup = await setupWorkspace(workspaceDir, MASTER_PASSWORD);
    try {
      await expect(recoverWorkspace(workspaceDir, "not-a-recovery-key", NEW_PASSWORD)).rejects.toThrow(/format/);
      await expect(recoverWorkspace(workspaceDir, setup.recoveryKey, "short")).rejects.toThrow(/12 and 1024/);
    } finally {
      setup.databaseKey.fill(0);
    }
  });

  it("refuses to create a replacement database when a ready vault has lost its database file", async () => {
    const setup = await setupWorkspace(workspaceDir, MASTER_PASSWORD);
    setup.databaseKey.fill(0);
    rmSync(join(workspaceDir, "core.db"), { force: true });
    expect(getWorkspaceSecurityStatus(workspaceDir).state).toBe("damaged");
    await expect(unlockWorkspace(workspaceDir, MASTER_PASSWORD)).rejects.toThrow(/missing/);
  });
});

import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import Database from "better-sqlite3-multiple-ciphers";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ContentAddressedBlobStore, SqliteStorage } from "@kos/adapters-desktop";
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

  it("encrypts existing image blobs when passphrase protection is enabled", async () => {
    const databasePath = join(workspaceDir, "core.db");
    const blobBytes = new Uint8Array([
      0x4b, 0x4f, 0x53, 0x2d, 0x49, 0x4d, 0x41, 0x47,
      0x45, 0x2d, 0x53, 0x45, 0x43, 0x52, 0x45, 0x54,
    ]);
    const plaintext = SqliteStorage.open({ path: databasePath, snapshotDir: join(workspaceDir, "snapshots") });
    const hash = plaintext.putBlob(blobBytes, "image/png");
    plaintext.close();

    const blobPath = join(workspaceDir, "blobs", hash);
    expect(readFileSync(blobPath).includes(Buffer.from(blobBytes))).toBe(true);

    const setup = await setupWorkspace(workspaceDir, MASTER);
    try {
      const encryptedFile = readFileSync(blobPath);
      expect(encryptedFile.includes(Buffer.from(blobBytes))).toBe(false);

      const withoutKey = new ContentAddressedBlobStore(join(workspaceDir, "blobs"));
      try {
        expect(() => withoutKey.get(hash)).toThrow(/encrypted|unlock/i);
      } finally {
        withoutKey.close();
      }

      const protectedStorage = SqliteStorage.open({
        path: databasePath,
        snapshotDir: join(workspaceDir, "snapshots"),
        encryptionKey: setup.databaseKey,
      });
      expect(protectedStorage.getBlob(hash)).toEqual({ mediaType: "image/png", bytes: blobBytes });
      protectedStorage.close();
    } finally {
      setup.databaseKey.fill(0);
    }
  });

  it("recovers an interrupted passphrase-removal blob swap without exposing plaintext", async () => {
    const setup = await setupWorkspace(workspaceDir, MASTER);
    try {
      const databasePath = join(workspaceDir, "core.db");
      const blobDirectory = join(workspaceDir, "blobs");
      const blobBytes = new Uint8Array([
        0x43, 0x52, 0x41, 0x53, 0x48, 0x2d, 0x53, 0x41,
        0x46, 0x45, 0x2d, 0x42, 0x4c, 0x4f, 0x42, 0x21,
      ]);
      const storage = SqliteStorage.open({
        path: databasePath,
        snapshotDir: join(workspaceDir, "snapshots"),
        encryptionKey: setup.databaseKey,
      });
      const hash = storage.putBlob(blobBytes, "image/png");
      storage.writeMeta("interrupted-removal", "encrypted db backup must be restored");
      storage.close();

      // Simulate a crash after one or more database files were replaced by
      // plaintext, while the active vault still advertises an encrypted DB.
      const databaseBackup = databasePath + ".123.0123456789ab.disabled.tmp.encrypted";
      copyFileSync(databasePath, databaseBackup);
      const partlyDecrypted = new Database(databasePath);
      const databaseKey = Buffer.from(setup.databaseKey);
      try {
        partlyDecrypted.pragma("cipher = 'chacha20'");
        partlyDecrypted.key(databaseKey);
        partlyDecrypted.rekey(Buffer.alloc(0));
      } finally {
        databaseKey.fill(0);
        partlyDecrypted.close();
      }

      const plaintextStage = blobDirectory + ".crash.decrypted.tmp";
      const encryptedBackup = blobDirectory + ".crash.encrypted.tmp";
      const encryptedBlobs = new ContentAddressedBlobStore(blobDirectory, setup.databaseKey);
      try {
        encryptedBlobs.copyTo(plaintextStage);
      } finally {
        encryptedBlobs.close();
      }

      // Simulate a process crash after installing plaintext blobs but before
      // retiring security.json. The next status read must restore the encrypted copy.
      renameSync(blobDirectory, encryptedBackup);
      renameSync(plaintextStage, blobDirectory);
      expect(readFileSync(join(blobDirectory, hash)).includes(Buffer.from(blobBytes))).toBe(true);

      expect(getWorkspaceSecurityStatus(workspaceDir).state).toBe("locked");
      expect(readFileSync(join(blobDirectory, hash)).includes(Buffer.from(blobBytes))).toBe(false);
      expect(existsSync(databaseBackup)).toBe(false);
      expect(() => SqliteStorage.open({
        path: databasePath,
        snapshotDir: join(workspaceDir, "snapshots"),
      })).toThrow();

      const reopened = SqliteStorage.open({
        path: databasePath,
        snapshotDir: join(workspaceDir, "snapshots"),
        encryptionKey: setup.databaseKey,
      });
      expect(reopened.readMeta("interrupted-removal")).toBe("encrypted db backup must be restored");
      expect(reopened.getBlob(hash)).toEqual({ mediaType: "image/png", bytes: blobBytes });
      reopened.close();
      expect(existsSync(encryptedBackup)).toBe(false);
    } finally {
      setup.databaseKey.fill(0);
    }
  });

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
  }, 15_000);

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
      const blobBytes = new Uint8Array([
        0x42, 0x4c, 0x4f, 0x42, 0x2d, 0x54, 0x4f, 0x2d,
        0x44, 0x45, 0x43, 0x52, 0x59, 0x50, 0x54, 0x21,
      ]);
      const blobHash = storage.putBlob(blobBytes, "image/webp");
      storage.close();
      expect(readFileSync(join(workspaceDir, "blobs", blobHash)).includes(Buffer.from(blobBytes))).toBe(false);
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
      expect(readFileSync(join(workspaceDir, "blobs", blobHash)).includes(Buffer.from(blobBytes))).toBe(true);
      expect(plaintext.getBlob(blobHash)).toEqual({ mediaType: "image/webp", bytes: blobBytes });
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

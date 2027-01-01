import {
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SqliteStorage } from "@kos/adapters-desktop";
import { setupWorkspace } from "./workspace-security.js";
import {
  createEncryptedWorkspaceBackup,
  extractAndVerifyWorkspaceBackup,
  removeExtractedWorkspaceBackup,
} from "./workspace-backup.js";

const MASTER = "correct horse battery staple";
const PRIVATE_MARKER = "this note body must never appear in the backup";

describe("encrypted workspace backup and restore", () => {
  let tempDir: string;
  let workspaceDir: string;
  let backupPath: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "kos-workspace-backup-"));
    workspaceDir = join(tempDir, "workspace");
    backupPath = join(tempDir, "white-workspace.wbackup");
    mkdirSync(join(workspaceDir, "snapshots"), { recursive: true });
  });

  afterEach(() => rmSync(tempDir, { recursive: true, force: true }));

  async function createWorkspace() {
    const setup = await setupWorkspace(workspaceDir, MASTER);
    const storage = SqliteStorage.open({
      path: join(workspaceDir, "core.db"),
      snapshotDir: join(workspaceDir, "snapshots"),
      encryptionKey: setup.databaseKey,
    });
    storage.writeMeta("backup-marker", PRIVATE_MARKER);
    storage.close();
    copyFileSync(
      join(workspaceDir, "core.db"),
      join(workspaceDir, "snapshots", "before-backup.db"),
    );
    return setup;
  }

  it("creates a portable encrypted archive and restores it using the master passphrase", async () => {
    const setup = await createWorkspace();
    let extractedDir: string | undefined;
    try {
      const fileName = await createEncryptedWorkspaceBackup(workspaceDir, backupPath);
      expect(fileName).toBe("white-workspace.wbackup");
      const archive = readFileSync(backupPath);
      expect(archive.subarray(0, 8).toString("ascii")).toBe("KOSWBKP1");
      expect(archive.includes(Buffer.from(PRIVATE_MARKER))).toBe(false);
      expect(archive.includes(Buffer.from(MASTER))).toBe(false);
      expect(archive.includes(Buffer.from(setup.recoveryKey))).toBe(false);

      const extracted = await extractAndVerifyWorkspaceBackup(
        workspaceDir,
        backupPath,
        "password",
        MASTER,
      );
      extractedDir = extracted.stagingDir;
      const storage = SqliteStorage.open({
        path: join(extracted.stagingDir, "core.db"),
        snapshotDir: join(extracted.stagingDir, "snapshots"),
        encryptionKey: extracted.databaseKey,
      });
      expect(storage.readMeta("backup-marker")).toBe(PRIVATE_MARKER);
      storage.close();

      const snapshot = SqliteStorage.open({
        path: join(extracted.stagingDir, "snapshots", "before-backup.db"),
        snapshotDir: join(extracted.stagingDir, "snapshots"),
        encryptionKey: extracted.databaseKey,
      });
      expect(snapshot.readMeta("backup-marker")).toBe(PRIVATE_MARKER);
      snapshot.close();
      extracted.databaseKey.fill(0);
    } finally {
      setup.databaseKey.fill(0);
      if (extractedDir) removeExtractedWorkspaceBackup(extractedDir);
    }
  });

  it("can authenticate a backup with its Recovery Key and rejects an incorrect credential", async () => {
    const setup = await createWorkspace();
    let extractedDir: string | undefined;
    try {
      await createEncryptedWorkspaceBackup(workspaceDir, backupPath);
      await expect(extractAndVerifyWorkspaceBackup(
        workspaceDir,
        backupPath,
        "password",
        "incorrect master passphrase",
      )).rejects.toThrow(/incorrect/);

      const extracted = await extractAndVerifyWorkspaceBackup(
        workspaceDir,
        backupPath,
        "recovery",
        setup.recoveryKey,
      );
      extractedDir = extracted.stagingDir;
      expect(extracted.databaseKey.equals(setup.databaseKey)).toBe(true);
      extracted.databaseKey.fill(0);
    } finally {
      setup.databaseKey.fill(0);
      if (extractedDir) removeExtractedWorkspaceBackup(extractedDir);
    }
  });

  it("rejects archives with modified payload bytes before opening the workspace", async () => {
    const setup = await createWorkspace();
    const tamperedPath = join(tempDir, "tampered.wbackup");
    try {
      await createEncryptedWorkspaceBackup(workspaceDir, backupPath);
      const bytes = readFileSync(backupPath);
      bytes[bytes.length - 1] = (bytes[bytes.length - 1]! ^ 0xff) & 0xff;
      writeFileSync(tamperedPath, bytes, { mode: 0o600 });
      await expect(extractAndVerifyWorkspaceBackup(
        workspaceDir,
        tamperedPath,
        "password",
        MASTER,
      )).rejects.toThrow(/integrity check/);
    } finally {
      setup.databaseKey.fill(0);
    }
  });
});

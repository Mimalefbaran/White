import {
  chmodSync,
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { finished } from "node:stream/promises";
import {
  unlockBackupWorkspace,
  type BackupCredentialType,
} from "./workspace-security";

const MAGIC = Buffer.from("KOSWBKP1", "ascii");
const HEADER_LENGTH_BYTES = 4;
const MAX_HEADER_BYTES = 1024 * 1024;
const MAX_BACKUP_BYTES = 10 * 1024 * 1024 * 1024;
const MAX_BACKUP_FILES = 512;

interface BackupFileEntry {
  path: string;
  size: number;
  sha256: string;
}

interface BackupManifest {
  version: 1;
  format: "white-encrypted-workspace";
  createdAt: string;
  files: BackupFileEntry[];
}

export interface ExtractedWorkspaceBackup {
  stagingDir: string;
  databaseKey: Buffer;
  createdAt: string;
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest("hex");
}

function writeChunk(
  stream: ReturnType<typeof createWriteStream>,
  chunk: Buffer,
): Promise<void> {
  return new Promise((resolve, reject) => {
    stream.write(chunk, (error?: Error | null) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function syncFile(path: string): void {
  const descriptor = openSync(path, "r+");
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

function collectWorkspaceFiles(workspaceDir: string): Array<{ path: string; absolutePath: string }> {
  const files: Array<{ path: string; absolutePath: string }> = [];
  for (const name of ["core.db", "security.json", "security.json.bak"]) {
    const absolutePath = join(workspaceDir, name);
    if (!existsSync(absolutePath)) continue;
    const info = lstatSync(absolutePath);
    if (!info.isFile() || info.isSymbolicLink()) {
      throw new Error("The workspace contains an unexpected backup source.");
    }
    files.push({ path: name, absolutePath });
  }

  const snapshotDir = join(workspaceDir, "snapshots");
  if (existsSync(snapshotDir)) {
    const info = lstatSync(snapshotDir);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error("The workspace snapshot directory is invalid.");
    }
    for (const entry of readdirSync(snapshotDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".db")) continue;
      const absolutePath = join(snapshotDir, entry.name);
      const fileInfo = lstatSync(absolutePath);
      if (!fileInfo.isFile() || fileInfo.isSymbolicLink()) continue;
      files.push({ path: "snapshots/" + entry.name, absolutePath });
    }
  }

  if (!files.some((file) => file.path === "core.db") ||
      !files.some((file) => file.path === "security.json")) {
    throw new Error("The workspace is missing its encrypted database or security metadata.");
  }
  if (files.length > MAX_BACKUP_FILES) {
    throw new Error("The workspace contains too many snapshot files to back up.");
  }
  return files;
}

/**
 * Create a portable archive of already-encrypted SQLite pages and encrypted
 * key envelopes. No plaintext database key or recovery phrase is written.
 */
export async function createEncryptedWorkspaceBackup(
  workspaceDir: string,
  destinationPath: string,
): Promise<string> {
  const destinationDir = dirname(destinationPath);
  mkdirSync(destinationDir, { recursive: true, mode: 0o700 });
  const collected = collectWorkspaceFiles(workspaceDir);
  const files: BackupFileEntry[] = [];
  let totalBytes = 0;

  for (const file of collected) {
    const size = statSync(file.absolutePath).size;
    if (!Number.isSafeInteger(size) || size <= 0) {
      throw new Error("A backup source file is empty or invalid: " + file.path);
    }
    totalBytes += size;
    if (totalBytes > MAX_BACKUP_BYTES) {
      throw new Error("The encrypted workspace exceeds the 10 GB backup limit.");
    }
    files.push({ path: file.path, size, sha256: await hashFile(file.absolutePath) });
  }

  const manifest: BackupManifest = {
    version: 1,
    format: "white-encrypted-workspace",
    createdAt: new Date().toISOString(),
    files,
  };
  const header = Buffer.from(JSON.stringify(manifest), "utf8");
  if (header.length > MAX_HEADER_BYTES) throw new Error("The backup manifest is too large.");

  const temporaryPath = destinationPath + "." + process.pid + "." + randomBytes(8).toString("hex") + ".tmp";
  const output = createWriteStream(temporaryPath, { flags: "wx", mode: 0o600 });
  try {
    await writeChunk(output, MAGIC);
    const headerLength = Buffer.alloc(HEADER_LENGTH_BYTES);
    headerLength.writeUInt32LE(header.length, 0);
    await writeChunk(output, headerLength);
    await writeChunk(output, header);

    for (const file of collected) {
      for await (const chunk of createReadStream(file.absolutePath)) {
        await writeChunk(output, chunk as Buffer);
      }
    }

    const outputFinished = finished(output);
    output.end();
    await outputFinished;
    chmodSync(temporaryPath, 0o600);
    syncFile(temporaryPath);
    renameSync(temporaryPath, destinationPath);
    chmodSync(destinationPath, 0o600);
    return basename(destinationPath);
  } catch (error) {
    output.destroy();
    throw error;
  } finally {
    rmSync(temporaryPath, { force: true });
  }
}

function readExactly(descriptor: number, length: number, position: number): Buffer {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const bytesRead = readSync(descriptor, buffer, offset, length - offset, position + offset);
    if (bytesRead === 0) throw new Error("The backup file is truncated.");
    offset += bytesRead;
  }
  return buffer;
}

function isSafeBackupRelativePath(path: unknown): path is string {
  if (typeof path !== "string" || path.length === 0 || path.length > 240) return false;
  if (path.includes("\\") || path.startsWith("/") || path.includes("\0")) return false;
  const parts = path.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return false;
  return path === "core.db" ||
    path === "security.json" ||
    path === "security.json.bak" ||
    (parts.length === 2 && parts[0] === "snapshots" && parts[1]!.endsWith(".db"));
}

function parseManifest(value: unknown): BackupManifest {
  if (typeof value !== "object" || value === null) throw new Error("The backup manifest is invalid.");
  const manifest = value as Record<string, unknown>;
  if (
    manifest["version"] !== 1 ||
    manifest["format"] !== "white-encrypted-workspace" ||
    typeof manifest["createdAt"] !== "string" ||
    !Number.isFinite(Date.parse(manifest["createdAt"])) ||
    !Array.isArray(manifest["files"]) ||
    manifest["files"].length < 2 ||
    manifest["files"].length > MAX_BACKUP_FILES
  ) {
    throw new Error("The backup manifest is invalid.");
  }

  const seen = new Set<string>();
  const files: BackupFileEntry[] = [];
  let totalBytes = 0;
  for (const raw of manifest["files"]) {
    if (typeof raw !== "object" || raw === null) throw new Error("The backup manifest is invalid.");
    const entry = raw as Record<string, unknown>;
    if (
      !isSafeBackupRelativePath(entry["path"]) ||
      seen.has(entry["path"]) ||
      !Number.isSafeInteger(entry["size"]) ||
      (entry["size"] as number) <= 0 ||
      typeof entry["sha256"] !== "string" ||
      !/^[0-9a-f]{64}$/.test(entry["sha256"])
    ) {
      throw new Error("The backup manifest contains an invalid file entry.");
    }
    seen.add(entry["path"]);
    totalBytes += entry["size"] as number;
    if (totalBytes > MAX_BACKUP_BYTES) throw new Error("The backup exceeds the supported size limit.");
    files.push({
      path: entry["path"],
      size: entry["size"] as number,
      sha256: entry["sha256"],
    });
  }

  if (!seen.has("core.db") || !seen.has("security.json")) {
    throw new Error("The backup is missing its encrypted database or security metadata.");
  }
  return {
    version: 1,
    format: "white-encrypted-workspace",
    createdAt: manifest["createdAt"],
    files,
  };
}

async function extractEntry(
  archivePath: string,
  destinationPath: string,
  start: number,
  size: number,
  expectedHash: string,
): Promise<void> {
  const output = createWriteStream(destinationPath, { flags: "wx", mode: 0o600 });
  const hash = createHash("sha256");
  let bytesWritten = 0;
  try {
    const input = createReadStream(archivePath, { start, end: start + size - 1 });
    for await (const chunk of input) {
      const buffer = chunk as Buffer;
      bytesWritten += buffer.length;
      hash.update(buffer);
      await writeChunk(output, buffer);
    }
    const outputFinished = finished(output);
    output.end();
    await outputFinished;
    const actualHash = hash.digest("hex");
    if (bytesWritten !== size || actualHash !== expectedHash) {
      throw new Error("Backup integrity check failed for " + basename(destinationPath) + ".");
    }
    chmodSync(destinationPath, 0o600);
  } catch (error) {
    output.destroy();
    rmSync(destinationPath, { force: true });
    throw error;
  }
}

/** Extract to an isolated staging directory and authenticate the encrypted DB before returning. */
export async function extractAndVerifyWorkspaceBackup(
  workspaceDir: string,
  archivePath: string,
  credentialType: BackupCredentialType,
  credential: string,
): Promise<ExtractedWorkspaceBackup> {
  const archiveInfo = lstatSync(archivePath);
  const archiveStat = statSync(archivePath);
  if (!archiveInfo.isFile() || archiveInfo.isSymbolicLink() ||
      archiveStat.size < MAGIC.length + HEADER_LENGTH_BYTES ||
      archiveStat.size > MAX_BACKUP_BYTES + MAX_HEADER_BYTES + MAGIC.length + HEADER_LENGTH_BYTES) {
    throw new Error("The selected file is not a supported White backup.");
  }

  const descriptor = openSync(archivePath, "r");
  let stagingDir = "";
  let databaseKey: Buffer | undefined;
  try {
    const magic = readExactly(descriptor, MAGIC.length, 0);
    if (!magic.equals(MAGIC)) throw new Error("This file is not a White encrypted workspace backup.");
    const headerLength = readExactly(descriptor, HEADER_LENGTH_BYTES, MAGIC.length).readUInt32LE(0);
    if (headerLength <= 0 || headerLength > MAX_HEADER_BYTES) throw new Error("The backup manifest length is invalid.");
    const header = readExactly(descriptor, headerLength, MAGIC.length + HEADER_LENGTH_BYTES);
    const manifest = parseManifest(JSON.parse(header.toString("utf8")) as unknown);
    const payloadStart = MAGIC.length + HEADER_LENGTH_BYTES + headerLength;
    const payloadBytes = manifest.files.reduce((sum, file) => sum + file.size, 0);
    if (payloadStart + payloadBytes !== archiveStat.size) {
      throw new Error("The backup size does not match its manifest.");
    }

    stagingDir = workspaceDir + ".restore-" + process.pid + "-" + randomBytes(8).toString("hex");
    mkdirSync(join(stagingDir, "snapshots"), { recursive: true, mode: 0o700 });
    let cursor = payloadStart;

    for (const file of manifest.files) {
      const destinationPath = join(stagingDir, ...file.path.split("/"));
      mkdirSync(dirname(destinationPath), { recursive: true, mode: 0o700 });
      await extractEntry(archivePath, destinationPath, cursor, file.size, file.sha256);
      cursor += file.size;
    }

    databaseKey = await unlockBackupWorkspace(stagingDir, credentialType, credential);
    return {
      stagingDir,
      databaseKey,
      createdAt: manifest.createdAt,
    };
  } catch (error) {
    databaseKey?.fill(0);
    if (stagingDir) rmSync(stagingDir, { recursive: true, force: true });
    throw error;
  } finally {
    closeSync(descriptor);
  }
}

export function removeExtractedWorkspaceBackup(stagingDir: string): void {
  rmSync(stagingDir, { recursive: true, force: true });
}

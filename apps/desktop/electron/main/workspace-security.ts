import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scrypt as scryptCallback,
} from "node:crypto";
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  readdirSync,
  mkdirSync,
  openSync,
  fsyncSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import { ContentAddressedBlobStore, SqliteStorage } from "@kos/adapters-desktop";

type Db = InstanceType<typeof Database>;

const VAULT_VERSION = 1 as const;
const CIPHER = "chacha20" as const;
const DATABASE_FILE = "core.db";
const VAULT_FILE = "security.json";
const SCRYPT_COST = 1 << 17;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 1;
const SCRYPT_MAX_MEMORY = 256 * 1024 * 1024;
const WRAP_KEY_BYTES = 32;
const DATABASE_KEY_BYTES = 32;
const RECOVERY_KEY_BYTES = 24;
const RECOVERY_HEX_LENGTH = RECOVERY_KEY_BYTES * 2;

interface KeyEnvelope {
  /** Missing only in legacy vaults; those are tried with the historical and current costs. */
  scryptCost?: number;
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

interface WorkspaceVault {
  version: typeof VAULT_VERSION;
  cipher: typeof CIPHER;
  state: "pending" | "ready";
  databaseExpected: boolean;
  autoLockMinutes?: number;
  password: KeyEnvelope;
  recovery: KeyEnvelope;
}

export type WorkspaceSecurityStatus =
  | { state: "unprotected"; hasExistingWorkspace: boolean }
  | { state: "setup-required"; hasExistingWorkspace: boolean }
  | { state: "locked"; hasExistingWorkspace: boolean }
  | { state: "unlocked"; hasExistingWorkspace: boolean }
  | { state: "damaged"; hasExistingWorkspace: boolean };

export interface WorkspaceSetupResult {
  recoveryKey: string;
  databaseKey: Buffer;
}

function vaultPath(workspaceDir: string): string {
  return join(workspaceDir, VAULT_FILE);
}

function databasePath(workspaceDir: string): string {
  return join(workspaceDir, DATABASE_FILE);
}

function createWorkspaceDirectories(workspaceDir: string): void {
  const snapshotDir = join(workspaceDir, "snapshots");
  mkdirSync(workspaceDir, { recursive: true, mode: 0o700 });
  mkdirSync(snapshotDir, { recursive: true, mode: 0o700 });
  chmodSync(workspaceDir, 0o700);
  chmodSync(snapshotDir, 0o700);
}

function hasDatabase(workspaceDir: string): boolean {
  const path = databasePath(workspaceDir);
  return existsSync(path) && statSync(path).isFile() && statSync(path).size > 0;
}

function removeTemporaryDatabaseFiles(path: string): void {
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    rmSync(path + suffix, { force: true });
  }
}

function cleanupStaleEncryptionTemps(workspaceDir: string): void {
  for (const dir of [workspaceDir, join(workspaceDir, "snapshots")]) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !/\.(?:encrypted|decrypted)\.tmp(?:-(?:journal|wal|shm))?$/.test(entry.name)) continue;
      const tempPath = join(dir, entry.name.replace(/-(?:journal|wal|shm)$/, ""));
      removeTemporaryDatabaseFiles(tempPath);
    }
  }
  if (!existsSync(workspaceDir)) return;

  // Decide recovery from the vault names before deleting retired names. If
  // neither active vault exists, retirement was reached only after every
  // database and blob swap had succeeded, so the plaintext workspace won.
  const hasActiveVault =
    existsSync(vaultPath(workspaceDir)) || existsSync(`${vaultPath(workspaceDir)}.bak`);

  // A passphrase-removal operation stages each database/snapshot and the blob
  // directory beside the protected originals. If a vault is still active,
  // restore every encrypted backup before allowing the workspace to unlock.
  const databaseDirs = [workspaceDir, join(workspaceDir, "snapshots")];
  const encryptedDatabaseBackups: Array<{ original: string; backup: string; directory: string }> = [];
  const databaseBackupPattern = /^(.+\.db)\.\d+\.[0-9a-f]{12}\.disabled\.tmp\.encrypted$/;
  for (const directory of databaseDirs) {
    if (!existsSync(directory)) continue;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const match = databaseBackupPattern.exec(entry.name);
      if (!match) continue;
      encryptedDatabaseBackups.push({
        original: join(directory, match[1] as string),
        backup: join(directory, entry.name),
        directory,
      });
    }
  }

  for (const item of encryptedDatabaseBackups) {
    if (hasActiveVault) {
      rmSync(item.original, { force: true });
      renameSync(item.backup, item.original);
    } else {
      rmSync(item.backup, { force: true });
    }
    syncDirectory(item.directory);
  }

  const retiredVaults = readdirSync(workspaceDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^security\.json(?:\.bak)?\..+\.disabled\.tmp$/.test(entry.name));
  for (const entry of retiredVaults) rmSync(join(workspaceDir, entry.name), { force: true });

  const entries = readdirSync(workspaceDir, { withFileTypes: true });
  const encryptedBackups = entries
    .filter((entry) => entry.isDirectory() && /^blobs\..+\.encrypted\.tmp$/.test(entry.name))
    .map((entry) => join(workspaceDir, entry.name));
  const plaintextStages = entries
    .filter((entry) => entry.isDirectory() && /^blobs\..+\.decrypted\.tmp$/.test(entry.name))
    .map((entry) => join(workspaceDir, entry.name));

  for (const stage of plaintextStages) rmSync(stage, { recursive: true, force: true });

  const activeBlobs = join(workspaceDir, "blobs");
  if (hasActiveVault && encryptedBackups.length > 0) {
    // The vault is still authoritative. Discard any half-installed plaintext
    // directory and put the encrypted original back where the adapter expects it.
    const [restore, ...stale] = encryptedBackups;
    rmSync(activeBlobs, { recursive: true, force: true });
    renameSync(restore as string, activeBlobs);
    for (const backup of stale) rmSync(backup, { recursive: true, force: true });
    syncDirectory(workspaceDir);
  } else {
    // No active vault means the removal reached its commit point. The active
    // directory (when present) is plaintext; encrypted rollback copies are stale.
    for (const backup of encryptedBackups) rmSync(backup, { recursive: true, force: true });
  }
}

export function getWorkspaceSecurityStatus(
  workspaceDir: string,
  isUnlocked = false,
): WorkspaceSecurityStatus {
  cleanupStaleEncryptionTemps(workspaceDir);
  const hasExistingWorkspace = hasDatabase(workspaceDir);
  if (isUnlocked) return { state: "unlocked", hasExistingWorkspace };

  const path = vaultPath(workspaceDir);
  if (!existsSync(path) && !existsSync(`${path}.bak`)) {
    // Passphrase protection is opt-in. A missing vault means the plaintext
    // workspace can be opened directly and protected later from Settings.
    return { state: "unprotected", hasExistingWorkspace };
  }

  try {
    const vault = readVault(workspaceDir);
    if (
      !hasDatabase(workspaceDir) &&
      (vault.state === "ready" || vault.databaseExpected)
    ) {
      return { state: "damaged", hasExistingWorkspace: false };
    }
    return { state: "locked", hasExistingWorkspace };
  } catch {
    return { state: "damaged", hasExistingWorkspace };
  }
}

export function validateMasterPassword(password: unknown): asserts password is string {
  if (typeof password !== "string" || password.length < 12 || Buffer.byteLength(password, "utf8") > 1024) {
    throw new Error("Use a passphrase between 12 and 1024 characters.");
  }
}

export function normalizeRecoveryKey(value: unknown): string {
  if (typeof value !== "string") throw new Error("Enter your Recovery Key.");
  const normalized = value
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u2066-\u2069]/g, "")
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) - 0x06F0))
    .replace(/[\s\-\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, "")
    .toUpperCase();
  if (!new RegExp("^[0-9A-F]{" + RECOVERY_HEX_LENGTH + "}$").test(normalized)) {
    throw new Error("The Recovery Key format is not valid.");
  }
  return normalized;
}

function formatRecoveryKey(): string {
  const hex = randomBytes(RECOVERY_KEY_BYTES).toString("hex").toUpperCase();
  return hex.match(/.{1,4}/g)!.join("-");
}

function deriveWrappingKey(secret: string, salt: Buffer, cost = SCRYPT_COST): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(
      secret,
      salt,
      WRAP_KEY_BYTES,
      {
        N: cost,
        r: SCRYPT_BLOCK_SIZE,
        p: SCRYPT_PARALLELIZATION,
        maxmem: SCRYPT_MAX_MEMORY,
      },
      (error, derivedKey) => {
        if (error) reject(error);
        else resolve(derivedKey);
      },
    );
  });
}

async function wrapDatabaseKey(secret: string, databaseKey: Buffer, purpose: "password" | "recovery"): Promise<KeyEnvelope> {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const wrappingKey = await deriveWrappingKey(secret, salt);
  try {
    const cipher = createCipheriv("aes-256-gcm", wrappingKey, iv);
    cipher.setAAD(Buffer.from(`kos:database-key:v${VAULT_VERSION}:${purpose}`, "utf8"));
    const ciphertext = Buffer.concat([cipher.update(databaseKey), cipher.final()]);
    return {
      scryptCost: SCRYPT_COST,
      salt: salt.toString("base64"),
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    };
  } finally {
    wrappingKey.fill(0);
  }
}

function decodeEnvelopePart(value: string, expectedBytes: number): Buffer {
  const decoded = Buffer.from(value, "base64");
  if (decoded.length !== expectedBytes || decoded.toString("base64") !== value) {
    throw new Error("Security metadata is invalid.");
  }
  return decoded;
}

async function unwrapDatabaseKey(
  secret: string,
  envelope: KeyEnvelope,
  purpose: "password" | "recovery",
): Promise<Buffer> {
  const salt = decodeEnvelopePart(envelope.salt, 16);
  const iv = decodeEnvelopePart(envelope.iv, 12);
  const tag = decodeEnvelopePart(envelope.tag, 16);
  const ciphertext = decodeEnvelopePart(envelope.ciphertext, DATABASE_KEY_BYTES);
  // Older vaults did not persist N. 000b9f1 used 2^15; the following
  // revision used 2^17.  Try both only for metadata without an explicit cost.
  const costs = envelope.scryptCost === undefined
    ? [1 << 15, SCRYPT_COST]
    : [envelope.scryptCost];
  for (const cost of costs) {
    if (!Number.isInteger(cost) || cost < (1 << 14) || cost > (1 << 18)) {
      throw new Error("Security metadata is invalid.");
    }
    const wrappingKey = await deriveWrappingKey(secret, salt, cost);
    try {
      const decipher = createDecipheriv("aes-256-gcm", wrappingKey, iv);
      decipher.setAAD(Buffer.from(`kos:database-key:v${VAULT_VERSION}:${purpose}`, "utf8"));
      decipher.setAuthTag(tag);
      const databaseKey = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      if (databaseKey.length === DATABASE_KEY_BYTES) return databaseKey;
      databaseKey.fill(0);
    } catch {
      // A failed authentication tag means this cost did not unwrap the key.
    } finally {
      wrappingKey.fill(0);
    }
  }
  throw new Error(
    purpose === "password"
      ? "The passphrase is incorrect. Use your Recovery Key if you have forgotten it."
      : "The Recovery Key is incorrect.",
  );
}

function isEnvelope(value: unknown): value is KeyEnvelope {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return ["salt", "iv", "tag", "ciphertext"].every(
    (field) => typeof item[field] === "string",
  );
}

function parseVault(text: string): WorkspaceVault {
  const parsed = JSON.parse(text) as unknown;
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("The security metadata file is invalid.");
  }
  const value = parsed as Record<string, unknown>;
  if (
    value["version"] !== VAULT_VERSION ||
    value["cipher"] !== CIPHER ||
    (value["state"] !== "pending" && value["state"] !== "ready") ||
    typeof value["databaseExpected"] !== "boolean" ||
    (value["autoLockMinutes"] !== undefined &&
      ![0, 1, 5, 10, 15, 30].includes(value["autoLockMinutes"] as number)) ||
    !isEnvelope(value["password"]) ||
    !isEnvelope(value["recovery"])
  ) {
    throw new Error("The security metadata file is invalid.");
  }
  for (const envelope of [value["password"], value["recovery"]] as KeyEnvelope[]) {
    if (envelope.scryptCost !== undefined &&
        (!Number.isInteger(envelope.scryptCost) || envelope.scryptCost < (1 << 14) || envelope.scryptCost > (1 << 18))) {
      throw new Error("The security metadata file is invalid.");
    }
  }
  return value as unknown as WorkspaceVault;
}

function readVault(workspaceDir: string): WorkspaceVault {
  const target = vaultPath(workspaceDir);
  let primaryError: unknown;
  for (const candidate of [target, `${target}.bak`]) {
    try {
      return parseVault(readFileSync(candidate, "utf8"));
    } catch (error) {
      primaryError ??= error;
    }
  }
  throw new Error("The security metadata file cannot be read.", { cause: primaryError });
}

function syncFile(path: string): void {
  // fsync requires a writable descriptor on some platforms (notably Windows).
  const descriptor = openSync(path, "r+");
  try { fsyncSync(descriptor); } finally { closeSync(descriptor); }
}

function syncDirectory(path: string): void {
  // Directory handles are not fsync-able on Windows and some filesystems.
  // The vault files themselves have already been fsynced before these renames.
  if (process.platform === "win32") return;
  const descriptor = openSync(path, "r");
  try {
    try {
      fsyncSync(descriptor);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EPERM" && code !== "EINVAL" && code !== "ENOTSUP" && code !== "EISDIR") {
        throw error;
      }
    }
  } finally {
    closeSync(descriptor);
  }
}

function writeVault(workspaceDir: string, vault: WorkspaceVault): void {
  createWorkspaceDirectories(workspaceDir);
  const target = vaultPath(workspaceDir);
  const backup = `${target}.bak`;
  const serialized = JSON.stringify(vault, null, 2);
  const suffix = `${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const primaryTemp = `${target}.${suffix}`;
  const backupTemp = `${backup}.${suffix}`;
  try {
    for (const temporary of [primaryTemp, backupTemp]) {
      writeFileSync(temporary, serialized, { encoding: "utf8", flag: "wx", mode: 0o600 });
      chmodSync(temporary, 0o600);
      syncFile(temporary);
    }
    // Both names always contain the same newest valid vault. Never copy a
    // possibly-corrupt primary over the last known-good backup.
    renameSync(backupTemp, backup);
    renameSync(primaryTemp, target);
    chmodSync(backup, 0o600);
    chmodSync(target, 0o600);
    syncDirectory(workspaceDir);
  } finally {
    rmSync(primaryTemp, { force: true });
    rmSync(backupTemp, { force: true });
  }
}

function verifyEncryptedDatabase(path: string, databaseKey: Buffer): void {
  const db = new Database(path);
  const key = Buffer.from(databaseKey);
  try {
    db.pragma(`cipher = '${CIPHER}'`);
    db.key(key);
    const schema = db.prepare("SELECT name FROM sqlite_master LIMIT 1").all();
    const integrity = db.pragma("quick_check") as Array<{ quick_check: string }>;
    if (integrity[0]?.quick_check !== "ok") {
      throw new Error("The encrypted database failed its integrity check.");
    }
    void schema;
  } finally {
    key.fill(0);
    db.close();
  }
}

function encryptExistingPlainDatabase(path: string, databaseKey: Buffer): void {
  // Encrypt a sibling copy first. A failed re-key must never leave the user's
  // only plaintext database half-converted or inaccessible.
  const stagingPath = path + "." + process.pid + "." + randomBytes(6).toString("hex") + ".encrypted.tmp";
  const source = new Database(path);
  let sourceOpen = true;
  const key = Buffer.from(databaseKey);
  let encrypted: Db | undefined;
  try {
    const integrity = source.pragma("quick_check") as Array<{ quick_check: string }>;
    if (integrity[0]?.quick_check !== "ok") {
      throw new Error("The existing workspace database failed its integrity check.");
    }

    // Re-keying a plaintext WAL database requires a rollback-journal mode.
    const checkpoint = source.pragma("wal_checkpoint(TRUNCATE)") as Array<{ busy: number }>;
    if (checkpoint[0]?.busy) {
      throw new Error("Could not checkpoint the existing database before encryption.");
    }
    source.pragma("journal_mode = DELETE");
    source.close();
    sourceOpen = false;

    copyFileSync(path, stagingPath);
    chmodSync(stagingPath, 0o600);
    encrypted = new Database(stagingPath);
    encrypted.pragma("cipher = '" + CIPHER + "'");
    encrypted.rekey(key);

    // Verify every page before replacing the original file.
    encrypted.prepare("SELECT name FROM sqlite_master").all();
    const after = encrypted.pragma("quick_check") as Array<{ quick_check: string }>;
    if (after[0]?.quick_check !== "ok") {
      throw new Error("The workspace could not be verified after encryption.");
    }
    encrypted.close();
    encrypted = undefined;
    verifyEncryptedDatabase(stagingPath, databaseKey);

    // Same-directory rename replaces the plaintext file only after verification.
    renameSync(stagingPath, path);
    chmodSync(path, 0o600);
    verifyEncryptedDatabase(path, databaseKey);
  } finally {
    key.fill(0);
    encrypted?.close();
    if (sourceOpen) source.close();
    removeTemporaryDatabaseFiles(stagingPath);
  }
}

function openAndCloseEncryptedStorage(workspaceDir: string, databaseKey: Buffer): void {
  const path = databasePath(workspaceDir);
  const storage = SqliteStorage.open({
    path,
    snapshotDir: join(workspaceDir, "snapshots"),
    encryptionKey: databaseKey,
  });
  storage.close();
  chmodSync(path, 0o600);
}

function encryptLegacySnapshots(workspaceDir: string, databaseKey: Buffer): void {
  const snapshotDir = join(workspaceDir, "snapshots");
  if (!existsSync(snapshotDir)) return;
  for (const entry of readdirSync(snapshotDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".db")) continue;
    const path = join(snapshotDir, entry.name);
    try {
      verifyEncryptedDatabase(path, databaseKey);
    } catch {
      // A damaged snapshot is expendable history, not the authoritative workspace.
      // Never let one corrupt snapshot prevent opening core.db.
      try {
        encryptExistingPlainDatabase(path, databaseKey);
      } catch {
        continue;
      }
    }
    chmodSync(path, 0o600);
  }
}

function ensureEncryptedWorkspace(
  workspaceDir: string,
  databaseKey: Buffer,
  allowCreate: boolean,
): void {
  createWorkspaceDirectories(workspaceDir);
  const path = databasePath(workspaceDir);

  if (existsSync(path) && statSync(path).size > 0) {
    let alreadyEncrypted = false;
    try {
      verifyEncryptedDatabase(path, databaseKey);
      alreadyEncrypted = true;
    } catch {
      // A legacy installation has a plaintext SQLite file. Validate it as
      // plaintext before attempting the one-time in-place re-key operation.
    }
    if (!alreadyEncrypted) encryptExistingPlainDatabase(path, databaseKey);
  } else if (!allowCreate) {
    throw new Error("The encrypted workspace database is missing. Restore it from a backup.");
  }

  openAndCloseEncryptedStorage(workspaceDir, databaseKey);
  encryptLegacySnapshots(workspaceDir, databaseKey);
}


/**
 * Create and verify a plaintext sibling copy of an encrypted SQLite database.
 * The caller is responsible for atomically replacing the original file only
 * after every workspace database and snapshot has been staged successfully.
 */
function createDecryptedDatabaseCopy(path: string, databaseKey: Buffer): string {
  const stagingPath = path + "." + process.pid + "." + randomBytes(6).toString("hex") + ".decrypted.tmp";
  const source = new Database(path);
  const key = Buffer.from(databaseKey);
  let sourceOpen = true;
  let staging: Db | undefined;
  try {
    source.pragma(`cipher = '${CIPHER}'`);
    source.key(key);
    const integrity = source.pragma("quick_check") as Array<{ quick_check: string }>;
    if (integrity[0]?.quick_check !== "ok") {
      throw new Error("The encrypted database failed its integrity check.");
    }
    const checkpoint = source.pragma("wal_checkpoint(TRUNCATE)") as Array<{ busy: number }>;
    if (checkpoint[0]?.busy) {
      throw new Error("Could not checkpoint the encrypted database before removing passphrase protection.");
    }
    source.pragma("journal_mode = DELETE");
    source.close();
    sourceOpen = false;

    copyFileSync(path, stagingPath);
    chmodSync(stagingPath, 0o600);
    staging = new Database(stagingPath);
    staging.pragma(`cipher = '${CIPHER}'`);
    staging.key(key);
    staging.rekey(Buffer.alloc(0));
    staging.close();
    staging = undefined;

    const plaintext = new Database(stagingPath);
    try {
      plaintext.prepare("SELECT name FROM sqlite_master LIMIT 1").all();
      const after = plaintext.pragma("quick_check") as Array<{ quick_check: string }>;
      if (after[0]?.quick_check !== "ok") {
        throw new Error("The workspace could not be verified after removing passphrase protection.");
      }
    } finally {
      plaintext.close();
    }
    return stagingPath;
  } catch (error) {
    removeTemporaryDatabaseFiles(stagingPath);
    throw error;
  } finally {
    key.fill(0);
    staging?.close();
    if (sourceOpen) source.close();
  }
}

/**
 * Remove passphrase protection without discarding notes or snapshots. All
 * encrypted databases are staged and verified before any original is
 * replaced; encrypted originals are retained as rollback copies until the
 * vault has been retired.
 */
export async function removeWorkspacePassphrase(
  workspaceDir: string,
  currentPassword: string,
): Promise<void> {
  if (
    typeof currentPassword !== "string" ||
    currentPassword.length === 0 ||
    Buffer.byteLength(currentPassword, "utf8") > 1024
  ) {
    throw new Error("Enter your current master passphrase.");
  }
  if (!hasDatabase(workspaceDir)) throw new Error("The encrypted workspace database is missing.");
  const vault = readVault(workspaceDir);
  const databaseKey = await unwrapDatabaseKey(currentPassword, vault.password, "password");
  const snapshotDir = join(workspaceDir, "snapshots");
  const databasePaths = [databasePath(workspaceDir)];
  if (existsSync(snapshotDir)) {
    for (const entry of readdirSync(snapshotDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".db")) {
        databasePaths.push(join(snapshotDir, entry.name));
      }
    }
  }

  const staged: Array<{ original: string; plaintext: string; encryptedBackup: string }> = [];
  const vaultPathname = vaultPath(workspaceDir);
  const vaultBackupPathname = `${vaultPathname}.bak`;
  const suffix = `${process.pid}.${randomBytes(6).toString("hex")}.disabled.tmp`;
  const blobDirectory = join(workspaceDir, "blobs");
  const plaintextBlobStage = `${blobDirectory}.${suffix}.decrypted.tmp`;
  const encryptedBlobBackup = `${blobDirectory}.${suffix}.encrypted.tmp`;
  const retiredVault = `${vaultPathname}.${suffix}`;
  const retiredVaultBackup = `${vaultBackupPathname}.${suffix}`;
  let primaryVaultRetired = false;
  let backupVaultRetired = false;
  let blobDirectoryRetired = false;
  let passphraseRemoved = false;
  try {
    verifyEncryptedDatabase(databasePath(workspaceDir), databaseKey);

    // Images live outside core.db. Stage a fully verified plaintext copy before
    // replacing the encrypted directory, so disabling protection cannot leave
    // image blobs unreadable by the now-unprotected workspace.
    mkdirSync(blobDirectory, { recursive: true, mode: 0o700 });
    rmSync(plaintextBlobStage, { recursive: true, force: true });
    const encryptedBlobs = new ContentAddressedBlobStore(blobDirectory, databaseKey);
    try {
      encryptedBlobs.copyTo(plaintextBlobStage);
    } finally {
      encryptedBlobs.close();
    }

    for (const original of databasePaths) {
      // Main storage must always be encrypted. Older snapshot folders can
      // contain legacy plaintext or damaged snapshots; only convert snapshots
      // that validate against this workspace's active database key.
      if (original !== databasePath(workspaceDir)) {
        try {
          verifyEncryptedDatabase(original, databaseKey);
        } catch {
          continue;
        }
      }
      const plaintext = createDecryptedDatabaseCopy(original, databaseKey);
      const encryptedBackup = original + "." + suffix + ".encrypted";
      copyFileSync(original, encryptedBackup);
      chmodSync(encryptedBackup, 0o600);
      staged.push({ original, plaintext, encryptedBackup });
    }

    try {
      for (const item of staged) {
        // Windows does not reliably replace an existing file with renameSync.
        // Move the encrypted original to its rollback path first, then install
        // the already-verified plaintext staging copy.
        rmSync(item.encryptedBackup, { force: true });
        renameSync(item.original, item.encryptedBackup);
        try {
          renameSync(item.plaintext, item.original);
          chmodSync(item.original, 0o600);
          syncFile(item.original);
        } catch (error) {
          if (!existsSync(item.original) && existsSync(item.encryptedBackup)) {
            renameSync(item.encryptedBackup, item.original);
          }
          throw error;
        }
      }

      rmSync(encryptedBlobBackup, { recursive: true, force: true });
      renameSync(blobDirectory, encryptedBlobBackup);
      blobDirectoryRetired = true;
      try {
        renameSync(plaintextBlobStage, blobDirectory);
        syncDirectory(workspaceDir);
      } catch (error) {
        if (!existsSync(blobDirectory) && existsSync(encryptedBlobBackup)) {
          renameSync(encryptedBlobBackup, blobDirectory);
          blobDirectoryRetired = false;
        }
        throw error;
      }
      syncDirectory(workspaceDir);
      if (existsSync(vaultPathname)) {
        renameSync(vaultPathname, retiredVault);
        primaryVaultRetired = true;
      }
      if (existsSync(vaultBackupPathname)) {
        renameSync(vaultBackupPathname, retiredVaultBackup);
        backupVaultRetired = true;
      }
      syncDirectory(workspaceDir);
      // Flush the directory after retiring both vault names, then remove the
      // retired copies. No later fallible filesystem operation may trigger a
      // rollback after the only active vault has been deleted.
      // Remove the backup first. If the process stops between these deletes,
      // no active vault remains and the already-decrypted workspace is usable.
      rmSync(retiredVaultBackup, { force: true });
      rmSync(retiredVault, { force: true });
      passphraseRemoved = true;
    } catch (error) {
      if (blobDirectoryRetired && existsSync(encryptedBlobBackup)) {
        rmSync(blobDirectory, { recursive: true, force: true });
        renameSync(encryptedBlobBackup, blobDirectory);
        blobDirectoryRetired = false;
      }
      for (const item of [...staged].reverse()) {
        if (existsSync(item.encryptedBackup)) {
          rmSync(item.original, { force: true });
          renameSync(item.encryptedBackup, item.original);
          chmodSync(item.original, 0o600);
        }
      }
      if (backupVaultRetired && existsSync(retiredVaultBackup)) {
        renameSync(retiredVaultBackup, vaultBackupPathname);
      }
      if (primaryVaultRetired && existsSync(retiredVault)) {
        renameSync(retiredVault, vaultPathname);
      }
      syncDirectory(workspaceDir);
      throw error;
    }
  } finally {
    for (const item of staged) {
      removeTemporaryDatabaseFiles(item.plaintext);
      rmSync(item.encryptedBackup, { force: true });
    }
    rmSync(plaintextBlobStage, { recursive: true, force: true });
    if (passphraseRemoved) {
      // The workspace is already usable without a vault. A leftover encrypted
      // copy is only a stale rollback artifact, so cleanup must not undo success.
      try {
        rmSync(encryptedBlobBackup, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup; never report a failed migration after the vault
        // has been retired and the plaintext workspace is authoritative.
      }
    }
    databaseKey.fill(0);
  }
}

/**
 * Move the current workspace out of the active path without deleting any data.
 * The archived directory can be inspected or restored manually if needed.
 */
export function startFreshWorkspace(workspaceDir: string): void {
  const parentDir = join(workspaceDir, "..");
  mkdirSync(parentDir, { recursive: true, mode: 0o700 });
  let archivedPath: string | undefined;

  if (existsSync(workspaceDir)) {
    const suffix = Date.now().toString(36) + "-" + randomBytes(6).toString("hex");
    archivedPath = workspaceDir + ".recovery-" + suffix;
    renameSync(workspaceDir, archivedPath);
  }

  try {
    createWorkspaceDirectories(workspaceDir);
  } catch (error) {
    if (archivedPath && !existsSync(workspaceDir)) {
      renameSync(archivedPath, workspaceDir);
    }
    throw error;
  }
}

export async function setupWorkspace(
  workspaceDir: string,
  password: string,
): Promise<WorkspaceSetupResult> {
  validateMasterPassword(password);
  if (existsSync(vaultPath(workspaceDir)) || existsSync(`${vaultPath(workspaceDir)}.bak`)) {
    throw new Error("Workspace security is already configured. Unlock or recover it instead.");
  }

  createWorkspaceDirectories(workspaceDir);
  const databaseExpected = hasDatabase(workspaceDir);
  const databaseKey = randomBytes(DATABASE_KEY_BYTES);
  const recoveryKey = formatRecoveryKey();
  try {
    const passwordEnvelope = await wrapDatabaseKey(password, databaseKey, "password");
    const recoveryEnvelope = await wrapDatabaseKey(
      normalizeRecoveryKey(recoveryKey),
      databaseKey,
      "recovery",
    );
    const pendingVault: WorkspaceVault = {
      version: VAULT_VERSION,
      cipher: CIPHER,
      state: "pending",
      databaseExpected,
      password: passwordEnvelope,
      recovery: recoveryEnvelope,
    };

    // Save both recovery paths before touching the database. If the process is
    // interrupted during re-keying, the pending vault can safely resume it.
    writeVault(workspaceDir, pendingVault);
    ensureEncryptedWorkspace(workspaceDir, databaseKey, !databaseExpected);
    writeVault(workspaceDir, { ...pendingVault, state: "ready", databaseExpected: true });
    return { recoveryKey, databaseKey };
  } catch (error) {
    databaseKey.fill(0);
    throw error;
  }
}

export async function unlockWorkspace(
  workspaceDir: string,
  password: string,
): Promise<Buffer> {
  if (typeof password !== "string" || password.length === 0 || Buffer.byteLength(password, "utf8") > 1024) {
    throw new Error("Enter your master passphrase.");
  }
  const vault = readVault(workspaceDir);
  const databaseKey = await unwrapDatabaseKey(password, vault.password, "password");
  try {
    ensureEncryptedWorkspace(workspaceDir, databaseKey, vault.state === "pending" && !vault.databaseExpected);
    if (vault.state !== "ready") writeVault(workspaceDir, { ...vault, state: "ready", databaseExpected: true });
    return databaseKey;
  } catch (error) {
    databaseKey.fill(0);
    throw error;
  }
}

export async function recoverWorkspace(
  workspaceDir: string,
  recoveryKeyValue: string,
  newPassword: string,
): Promise<Buffer> {
  validateMasterPassword(newPassword);
  const recoveryKey = normalizeRecoveryKey(recoveryKeyValue);
  const vault = readVault(workspaceDir);
  const databaseKey = await unwrapDatabaseKey(recoveryKey, vault.recovery, "recovery");
  try {
    const passwordEnvelope = await wrapDatabaseKey(newPassword, databaseKey, "password");
    // Validate and open the authoritative database before committing new credentials.
    ensureEncryptedWorkspace(workspaceDir, databaseKey, vault.state === "pending" && !vault.databaseExpected);
    writeVault(workspaceDir, { ...vault, state: "ready", databaseExpected: true, password: passwordEnvelope });
    return databaseKey;
  } catch (error) {
    databaseKey.fill(0);
    throw error;
  }
}


export type BackupCredentialType = "password" | "recovery";

export interface WorkspaceSecurityPreferences {
  passphraseEnabled: boolean;
  autoLockMinutes: number;
}

const AUTO_LOCK_CHOICES = [0, 1, 5, 10, 15, 30] as const;
const DEFAULT_AUTO_LOCK_MINUTES = 5;

export function getWorkspaceSecurityPreferences(
  workspaceDir: string,
): WorkspaceSecurityPreferences {
  if (!existsSync(vaultPath(workspaceDir)) && !existsSync(`${vaultPath(workspaceDir)}.bak`)) {
    return { passphraseEnabled: false, autoLockMinutes: 0 };
  }
  const vault = readVault(workspaceDir);
  return {
    passphraseEnabled: true,
    autoLockMinutes: vault.autoLockMinutes ?? DEFAULT_AUTO_LOCK_MINUTES,
  };
}

export function updateWorkspaceSecurityPreferences(
  workspaceDir: string,
  preferences: Pick<WorkspaceSecurityPreferences, "autoLockMinutes">,
): void {
  if (!AUTO_LOCK_CHOICES.includes(preferences.autoLockMinutes as (typeof AUTO_LOCK_CHOICES)[number])) {
    throw new Error("Choose a supported automatic lock interval.");
  }
  const vault = readVault(workspaceDir);
  writeVault(workspaceDir, { ...vault, autoLockMinutes: preferences.autoLockMinutes });
}

export async function changeMasterPassword(
  workspaceDir: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  if (
    typeof currentPassword !== "string" ||
    currentPassword.length === 0 ||
    Buffer.byteLength(currentPassword, "utf8") > 1024
  ) {
    throw new Error("Enter your current master passphrase.");
  }
  validateMasterPassword(newPassword);
  if (!hasDatabase(workspaceDir)) throw new Error("The encrypted workspace database is missing.");
  const vault = readVault(workspaceDir);
  const databaseKey = await unwrapDatabaseKey(currentPassword, vault.password, "password");
  try {
    verifyEncryptedDatabase(databasePath(workspaceDir), databaseKey);
    const password = await wrapDatabaseKey(newPassword, databaseKey, "password");
    writeVault(workspaceDir, { ...vault, password });
  } finally {
    databaseKey.fill(0);
  }
}

export async function rotateRecoveryKey(
  workspaceDir: string,
  currentPassword: string,
): Promise<string> {
  if (
    typeof currentPassword !== "string" ||
    currentPassword.length === 0 ||
    Buffer.byteLength(currentPassword, "utf8") > 1024
  ) {
    throw new Error("Enter your current master passphrase.");
  }
  if (!hasDatabase(workspaceDir)) throw new Error("The encrypted workspace database is missing.");
  const vault = readVault(workspaceDir);
  const databaseKey = await unwrapDatabaseKey(currentPassword, vault.password, "password");
  const recoveryKey = formatRecoveryKey();
  try {
    verifyEncryptedDatabase(databasePath(workspaceDir), databaseKey);
    const recovery = await wrapDatabaseKey(
      normalizeRecoveryKey(recoveryKey),
      databaseKey,
      "recovery",
    );
    writeVault(workspaceDir, { ...vault, recovery });
    return recoveryKey;
  } finally {
    databaseKey.fill(0);
  }
}

/** Verify an encrypted backup using either credential without mutating its files. */
export async function unlockBackupWorkspace(
  workspaceDir: string,
  credentialType: BackupCredentialType,
  credential: string,
): Promise<Buffer> {
  if (typeof credential !== "string" || credential.length === 0 || Buffer.byteLength(credential, "utf8") > 1024) {
    throw new Error("Enter the backup credential.");
  }
  const vault = readVault(workspaceDir);
  const databaseKey = credentialType === "password"
    ? await unwrapDatabaseKey(credential, vault.password, "password")
    : await unwrapDatabaseKey(normalizeRecoveryKey(credential), vault.recovery, "recovery");
  try {
    if (!vault.databaseExpected || vault.state !== "ready") {
      throw new Error("This backup does not contain a complete encrypted workspace.");
    }
    if (!hasDatabase(workspaceDir)) {
      throw new Error("The encrypted database is missing from this backup.");
    }
    verifyEncryptedDatabase(databasePath(workspaceDir), databaseKey);
    return databaseKey;
  } catch (error) {
    databaseKey.fill(0);
    throw error;
  }
}

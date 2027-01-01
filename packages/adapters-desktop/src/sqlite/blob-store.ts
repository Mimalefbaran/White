import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  opendirSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { blake3BytesHex, type NoteImageMediaType } from "@kos/domain";
import type { StoredBlob } from "@kos/ports";

const PLAIN_MAGIC = Buffer.from("KOSBLOB1", "ascii");
const ENCRYPTED_MAGIC = Buffer.from("KOSBLOB2", "ascii");
const PLAIN_HEADER_LENGTH = PLAIN_MAGIC.length + 1;
const NONCE_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const ENCRYPTED_HEADER_LENGTH = ENCRYPTED_MAGIC.length + 1 + NONCE_BYTES + AUTH_TAG_BYTES;

const MEDIA_TYPE_TO_CODE: Record<NoteImageMediaType, number> = {
  "image/webp": 1,
  "image/png": 2,
  "image/jpeg": 3,
};
const CODE_TO_MEDIA_TYPE: Readonly<Record<number, NoteImageMediaType | undefined>> = {
  1: "image/webp",
  2: "image/png",
  3: "image/jpeg",
};
const HASH_PATTERN = /^[0-9a-f]{64}$/;

export interface BlobPruneFileStats {
  /** Content-addressed files examined during the sweep. */
  scanned: number;
  /** Examined files that remain reachable from durable records. */
  retained: number;
  /** Unreferenced content-addressed files removed from disk. */
  removed: number;
}

/**
 * Immutable, content-addressed image storage.
 *
 * Unprotected workspaces retain the KOSBLOB1 envelope. When a workspace key
 * is supplied, payload bytes are stored as AES-256-GCM ciphertext (KOSBLOB2).
 * The key is domain-separated from the SQLite key with HKDF; each blob gets a
 * fresh nonce and authenticates its digest and media type as AAD.
 *
 * KOSBLOB1 files are upgraded in place when an encrypted workspace opens.
 * This makes interrupted migrations restartable: a directory may temporarily
 * contain both formats, and every old file is upgraded before the store opens.
 */
export class ContentAddressedBlobStore {
  private readonly memory = new Map<string, StoredBlob>();
  /** Hashes already verified or created by this store instance. */
  private readonly verified = new Map<string, NoteImageMediaType>();
  private readonly encryptionKey?: Buffer;

  constructor(private readonly directory?: string, workspaceKey?: Uint8Array) {
    if (workspaceKey) {
      if (workspaceKey.length !== 32) throw new Error("Workspace blob key must be 32 bytes");
      if (!directory) throw new Error("Encrypted blob storage requires a persistent directory");
      const master = Buffer.from(workspaceKey);
      try {
        this.encryptionKey = Buffer.from(hkdfSync(
          "sha256",
          master,
          Buffer.from("kos-workspace-blob-key-v1", "ascii"),
          Buffer.from("AES-256-GCM content-addressed images", "ascii"),
          32,
        ));
      } finally {
        master.fill(0);
      }
    }

    if (directory) {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      try {
        this.recoverAtomicReplacements();
        if (this.encryptionKey) this.upgradeLegacyFiles();
      } catch (error) {
        this.encryptionKey?.fill(0);
        throw error;
      }
    }
  }

  put(bytes: Uint8Array, mediaType: NoteImageMediaType): string {
    if (!(bytes instanceof Uint8Array)) throw new Error("Blob content must be bytes");
    const code = MEDIA_TYPE_TO_CODE[mediaType];
    if (!code) throw new Error("Unsupported blob media type");

    const hash = blake3BytesHex(bytes);
    const knownMediaType = this.verified.get(hash);
    if (knownMediaType) {
      if (knownMediaType !== mediaType) {
        throw new Error("Content-addressed blob media type mismatch: " + hash);
      }
      return hash;
    }

    if (!this.directory) {
      const current = this.memory.get(hash);
      if (current) {
        this.assertSameBlob(hash, current, bytes, mediaType);
      } else {
        this.memory.set(hash, { mediaType, bytes: new Uint8Array(bytes) });
      }
      this.verified.set(hash, mediaType);
      return hash;
    }

    const target = join(this.directory, hash);
    if (existsSync(target)) {
      const existing = this.get(hash);
      if (!existing) throw new Error("Blob disappeared while being stored: " + hash);
      this.assertSameBlob(hash, existing, bytes, mediaType);
      this.verified.set(hash, mediaType);
      return hash;
    }

    const encoded = this.encode(hash, bytes, mediaType);
    const temporary = join(
      this.directory,
      ".tmp-" + hash + "-" + randomBytes(8).toString("hex"),
    );
    let published = false;
    try {
      const fd = openSync(temporary, "wx", 0o600);
      try {
        writeFileSync(fd, encoded);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }

      try {
        // linkSync publishes without replacing an immutable object.
        linkSync(temporary, target);
        published = true;
        this.syncDirectory();
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary);
      if (published) this.syncDirectory();
    }

    if (!published) {
      const existing = this.get(hash);
      if (!existing) throw new Error("Blob disappeared during concurrent write: " + hash);
      this.assertSameBlob(hash, existing, bytes, mediaType);
    }
    this.verified.set(hash, mediaType);
    return hash;
  }

  get(hash: string): StoredBlob | undefined {
    if (!HASH_PATTERN.test(hash)) throw new Error("Invalid BLAKE3 blob hash");
    if (!this.directory) {
      const blob = this.memory.get(hash);
      return blob
        ? { mediaType: blob.mediaType, bytes: new Uint8Array(blob.bytes) }
        : undefined;
    }

    const file = join(this.directory, hash);
    if (!existsSync(file)) return undefined;
    const encoded = readFileSync(file);
    let mediaType: NoteImageMediaType | undefined;
    let bytes: Uint8Array;

    if (
      encoded.length >= PLAIN_HEADER_LENGTH &&
      encoded.subarray(0, PLAIN_MAGIC.length).equals(PLAIN_MAGIC)
    ) {
      mediaType = CODE_TO_MEDIA_TYPE[encoded[PLAIN_MAGIC.length] as number];
      if (!mediaType) throw new Error("Blob media type is invalid: " + hash);
      bytes = new Uint8Array(encoded.subarray(PLAIN_HEADER_LENGTH));
    } else if (
      encoded.length >= ENCRYPTED_HEADER_LENGTH &&
      encoded.subarray(0, ENCRYPTED_MAGIC.length).equals(ENCRYPTED_MAGIC)
    ) {
      if (!this.encryptionKey) {
        throw new Error("This image blob is encrypted; unlock the workspace to read it.");
      }
      mediaType = CODE_TO_MEDIA_TYPE[encoded[ENCRYPTED_MAGIC.length] as number];
      if (!mediaType) throw new Error("Blob media type is invalid: " + hash);
      const nonceStart = ENCRYPTED_MAGIC.length + 1;
      const nonce = encoded.subarray(nonceStart, nonceStart + NONCE_BYTES);
      const tagStart = nonceStart + NONCE_BYTES;
      const tag = encoded.subarray(tagStart, tagStart + AUTH_TAG_BYTES);
      const ciphertext = encoded.subarray(ENCRYPTED_HEADER_LENGTH);
      const code = encoded[ENCRYPTED_MAGIC.length] as number;
      try {
        const decipher = createDecipheriv("aes-256-gcm", this.encryptionKey, nonce);
        decipher.setAAD(this.aad(hash, code));
        decipher.setAuthTag(tag);
        bytes = new Uint8Array(Buffer.concat([decipher.update(ciphertext), decipher.final()]));
      } catch {
        throw new Error("Blob authentication failed: " + hash);
      }
    } else {
      throw new Error("Blob header is invalid: " + hash);
    }

    if (blake3BytesHex(bytes) !== hash) {
      throw new Error("Blob content hash mismatch: " + hash);
    }

    // A legacy workspace may have unencrypted blobs when passphrase protection
    // is enabled. Upgrade one file at a time using an atomic replacement.
    if (this.encryptionKey && encoded.subarray(0, PLAIN_MAGIC.length).equals(PLAIN_MAGIC)) {
      this.writeEncryptedAtomically(hash, bytes, mediaType);
    }
    this.verified.set(hash, mediaType);
    return { mediaType, bytes };
  }

  /** Copies all verified payloads into a new directory using the requested key mode. */
  copyTo(destinationDirectory: string, workspaceKey?: Uint8Array): void {
    const destination = new ContentAddressedBlobStore(destinationDirectory, workspaceKey);
    try {
      for (const hash of this.listHashes()) {
        const blob = this.get(hash);
        if (!blob) throw new Error("Blob disappeared while copying: " + hash);
        const copiedHash = destination.put(blob.bytes, blob.mediaType);
        if (copiedHash !== hash) throw new Error("Blob hash changed while copying: " + hash);
      }
    } finally {
      destination.close();
    }
  }

  listHashes(): string[] {
    if (!this.directory) return [...this.memory.keys()].sort();
    return readdirSync(this.directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && HASH_PATTERN.test(entry.name))
      .map((entry) => entry.name)
      .sort();
  }

  /**
   * Removes content-addressed files that are not reachable from durable
   * workspace records. Call only while the application owns the workspace's
   * single-instance lock and no writer can be publishing blobs concurrently.
   */
  removeUnreferenced(referencedHashes: ReadonlySet<string>): BlobPruneFileStats {
    if (!this.directory) return { scanned: 0, retained: 0, removed: 0 };

    let scanned = 0;
    let retained = 0;
    let removed = 0;
    const directory = opendirSync(this.directory);
    try {
      let entry = directory.readSync();
      while (entry) {
        if (entry.isFile() && HASH_PATTERN.test(entry.name)) {
          scanned += 1;
          if (referencedHashes.has(entry.name)) {
            retained += 1;
          } else {
            unlinkSync(join(this.directory, entry.name));
            this.verified.delete(entry.name);
            removed += 1;
          }
        }
        entry = directory.readSync();
      }
    } finally {
      directory.closeSync();
    }

    if (removed > 0) this.syncDirectory();
    return { scanned, retained, removed };
  }

  /** Zeroes the derived encryption key held by this store instance. */
  close(): void {
    this.encryptionKey?.fill(0);
    this.verified.clear();
    this.memory.clear();
  }

  private encode(hash: string, bytes: Uint8Array, mediaType: NoteImageMediaType): Buffer {
    const code = MEDIA_TYPE_TO_CODE[mediaType];
    if (!this.encryptionKey) {
      return Buffer.concat([PLAIN_MAGIC, Buffer.from([code]), Buffer.from(bytes)]);
    }

    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv("aes-256-gcm", this.encryptionKey, nonce);
    cipher.setAAD(this.aad(hash, code));
    const ciphertext = Buffer.concat([cipher.update(Buffer.from(bytes)), cipher.final()]);
    return Buffer.concat([
      ENCRYPTED_MAGIC,
      Buffer.from([code]),
      nonce,
      cipher.getAuthTag(),
      ciphertext,
    ]);
  }

  private aad(hash: string, code: number): Buffer {
    return Buffer.concat([ENCRYPTED_MAGIC, Buffer.from([code]), Buffer.from(hash, "hex")]);
  }

  private recoverAtomicReplacements(): void {
    const entries = readdirSync(this.directory as string, { withFileTypes: true });
    let changed = false;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const backup = /^([0-9a-f]{64})\.replace-[0-9a-f]+$/.exec(entry.name);
      if (!backup) continue;
      const target = join(this.directory as string, backup[1] as string);
      const backupPath = join(this.directory as string, entry.name);
      if (!existsSync(target)) renameSync(backupPath, target);
      else unlinkSync(backupPath);
      changed = true;
    }

    // A temp file is never acknowledged content-addressed data until its
    // final hash name exists. Remove it after resolving any replacement backup.
    for (const entry of readdirSync(this.directory as string, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.startsWith(".tmp-")) {
        unlinkSync(join(this.directory as string, entry.name));
        changed = true;
      }
    }
    if (changed) this.syncDirectory();
  }

  private upgradeLegacyFiles(): void {
    for (const hash of this.listHashes()) {
      const path = join(this.directory as string, hash);
      const fd = openSync(path, "r");
      const magic = Buffer.alloc(PLAIN_MAGIC.length);
      try {
        readSync(fd, magic, 0, magic.length, 0);
      } finally {
        closeSync(fd);
      }

      // Already-encrypted files are left for lazy authenticated reads. A
      // damaged image should remain isolated to that image, not prevent the
      // rest of the workspace from opening.
      if (magic.equals(ENCRYPTED_MAGIC)) continue;
      if (!magic.equals(PLAIN_MAGIC)) throw new Error("Blob header is invalid: " + hash);
      // Legacy plaintext must be verified and upgraded before the protected
      // workspace is considered open, or image bytes would remain exposed.
      this.get(hash);
    }
  }

  private writeEncryptedAtomically(
    hash: string,
    bytes: Uint8Array,
    mediaType: NoteImageMediaType,
  ): void {
    const target = join(this.directory as string, hash);
    const temporary = join(
      this.directory as string,
      ".tmp-upgrade-" + hash + "-" + randomBytes(8).toString("hex"),
    );
    const backup = target + ".replace-" + randomBytes(8).toString("hex");
    const encoded = this.encode(hash, bytes, mediaType);
    let backedUp = false;
    try {
      const fd = openSync(temporary, "wx", 0o600);
      try {
        writeFileSync(fd, encoded);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }

      renameSync(target, backup);
      backedUp = true;
      try {
        renameSync(temporary, target);
        this.syncDirectory();
        unlinkSync(backup);
        backedUp = false;
        this.syncDirectory();
      } catch (error) {
        if (backedUp && existsSync(backup)) {
          if (existsSync(target)) unlinkSync(target);
          renameSync(backup, target);
          backedUp = false;
          this.syncDirectory();
        }
        throw error;
      }
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary);
      // Preserve a backup if rollback itself failed; never destroy the only copy.
    }
  }

  /**
   * Persist directory-entry changes on POSIX filesystems as well as file data.
   * Windows does not expose a portable directory fsync through Node's fs API.
   */
  private syncDirectory(): void {
    if (!this.directory || process.platform === "win32") return;
    const fd = openSync(this.directory, "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  }

  private assertSameBlob(
    hash: string,
    stored: StoredBlob,
    bytes: Uint8Array,
    mediaType: NoteImageMediaType,
  ): void {
    if (stored.mediaType !== mediaType || !Buffer.from(stored.bytes).equals(Buffer.from(bytes))) {
      throw new Error("Content-addressed blob collision or media type mismatch: " + hash);
    }
  }
}

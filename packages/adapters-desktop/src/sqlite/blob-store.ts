import { randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { blake3BytesHex, type NoteImageMediaType } from "@kos/domain";
import type { StoredBlob } from "@kos/ports";

const MAGIC = Buffer.from("KOSBLOB1", "ascii");
const HEADER_LENGTH = MAGIC.length + 1;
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

/**
 * Immutable, content-addressed image storage.
 *
 * Files are named only by the BLAKE3 digest of their raw image bytes. A tiny
 * header carries the MIME type; the bytes themselves are written once. New
 * files are published with an atomic hard link, so a partially-written blob
 * is never visible under its final hash.
 */
export class ContentAddressedBlobStore {
  private readonly memory = new Map<string, StoredBlob>();
  /** Hashes already verified or created by this store instance. */
  private readonly verified = new Map<string, NoteImageMediaType>();

  constructor(private readonly directory?: string) {
    if (directory) mkdirSync(directory, { recursive: true });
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

    const temporary = join(
      this.directory,
      ".tmp-" + hash + "-" + randomBytes(8).toString("hex"),
    );
    const encoded = Buffer.concat([MAGIC, Buffer.from([code]), Buffer.from(bytes)]);
    let published = false;
    try {
      // Flush the complete payload before publishing its content-addressed name.
      // writeFileSync(fd, ...) leaves the descriptor open so fsyncSync can run.
      const fd = openSync(temporary, "wx", 0o600);
      try {
        writeFileSync(fd, encoded);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }

      try {
        // linkSync fails with EEXIST instead of replacing an immutable blob.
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

    // Only re-read and hash a blob when another writer won the publish race.
    // Autosaves within this process take the verified fast path above.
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
    if (
      encoded.length < HEADER_LENGTH ||
      !encoded.subarray(0, MAGIC.length).equals(MAGIC)
    ) {
      throw new Error("Blob header is invalid: " + hash);
    }

    const mediaType = CODE_TO_MEDIA_TYPE[encoded[MAGIC.length] as number];
    if (!mediaType) throw new Error("Blob media type is invalid: " + hash);
    const bytes = new Uint8Array(encoded.subarray(HEADER_LENGTH));
    if (blake3BytesHex(bytes) !== hash) {
      throw new Error("Blob content hash mismatch: " + hash);
    }
    this.verified.set(hash, mediaType);
    return { mediaType, bytes };
  }

  /**
   * Persist directory-entry changes on POSIX filesystems as well as file data.
   * Windows does not expose a portable directory fsync through Node's fs API;
   * the blob file itself is still flushed before its name is published.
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

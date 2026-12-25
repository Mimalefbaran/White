import { randomBytes } from "node:crypto";
import {
  existsSync,
  linkSync,
  mkdirSync,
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

  constructor(private readonly directory?: string) {
    if (directory) mkdirSync(directory, { recursive: true });
  }

  put(bytes: Uint8Array, mediaType: NoteImageMediaType): string {
    if (!(bytes instanceof Uint8Array)) throw new Error("Blob content must be bytes");
    const code = MEDIA_TYPE_TO_CODE[mediaType];
    if (!code) throw new Error("Unsupported blob media type");

    const hash = blake3BytesHex(bytes);
    if (!this.directory) {
      const current = this.memory.get(hash);
      if (current) {
        this.assertSameBlob(hash, current, bytes, mediaType);
      } else {
        this.memory.set(hash, { mediaType, bytes: new Uint8Array(bytes) });
      }
      return hash;
    }

    const target = join(this.directory, hash);
    if (existsSync(target)) {
      this.assertSameBlob(hash, this.read(hash)!, bytes, mediaType);
      return hash;
    }

    const temporary = join(
      this.directory,
      ".tmp-" + hash + "-" + randomBytes(8).toString("hex"),
    );
    const encoded = Buffer.concat([MAGIC, Buffer.from([code]), Buffer.from(bytes)]);
    try {
      writeFileSync(temporary, encoded, { flag: "wx", mode: 0o600 });
      try {
        // linkSync fails with EEXIST instead of replacing an immutable blob.
        linkSync(temporary, target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary);
    }

    // Also validates a blob published by a concurrent writer.
    this.assertSameBlob(hash, this.read(hash)!, bytes, mediaType);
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
    return { mediaType, bytes };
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

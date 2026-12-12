import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex } from "@noble/hashes/utils.js";

/** BLAKE3 hex digest of a UTF-8 string (item_versions.content_hash). */
export function blake3Hex(text: string): string {
  return bytesToHex(blake3(new TextEncoder().encode(text)));
}

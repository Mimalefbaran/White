import { OCR_LANGUAGES, type OcrLanguages, type RecognizeTextRequest } from "../../src/shared/ipc";

export const MAX_OCR_IMAGE_BYTES = 40 * 1024 * 1024;
export const MAX_OCR_IMAGE_SIDE = 10_000;
export const MAX_OCR_IMAGE_PIXELS = 40_000_000;
const MIN_OCR_IMAGE_SIDE = 16;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export interface ParsedRecognizeTextRequest extends RecognizeTextRequest {
  width: number;
  height: number;
}

/**
 * Read the pixel size from a PNG header (signature + IHDR chunk) without
 * decoding it. Returns null for anything that is not a well-formed PNG header.
 */
export function readPngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.byteLength < 24) return null;
  if (!PNG_SIGNATURE.every((value, index) => bytes[index] === value)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The first chunk must be IHDR with a 13-byte body.
  if (view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return null;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function isOcrLanguages(value: unknown): value is OcrLanguages {
  return typeof value === "string" && (OCR_LANGUAGES as readonly string[]).includes(value);
}

/**
 * Validate an OCR request from the renderer before any work is done: the
 * language set is a closed list and the image must be a bounded, well-formed
 * PNG, so a compromised renderer cannot make the main process decode
 * arbitrary or huge input.
 */
export function parseRecognizeTextRequest(raw: unknown): ParsedRecognizeTextRequest {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid text recognition request");
  }
  const request = raw as Record<string, unknown>;
  if (!isOcrLanguages(request["languages"])) throw new Error("Unsupported recognition language");

  const image = request["image"];
  if (!(image instanceof Uint8Array)) throw new Error("Invalid page image");
  if (image.byteLength === 0 || image.byteLength > MAX_OCR_IMAGE_BYTES) {
    throw new Error("Invalid page image size");
  }

  const size = readPngSize(image);
  if (!size) throw new Error("The page image must be a PNG");
  const { width, height } = size;
  if (
    width < MIN_OCR_IMAGE_SIDE || height < MIN_OCR_IMAGE_SIDE ||
    width > MAX_OCR_IMAGE_SIDE || height > MAX_OCR_IMAGE_SIDE ||
    width * height > MAX_OCR_IMAGE_PIXELS
  ) {
    throw new Error("The page image dimensions are not supported");
  }
  return { image, languages: request["languages"], width, height };
}

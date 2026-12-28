import { MAX_NOTE_PAGE_IMAGE_DATA_URL_LENGTH } from "@kos/domain";

const SUPPORTED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
]);
const SUPPORTED_EXTENSIONS = /\.(?:png|jpe?g|webp|gif|avif)$/i;
const WEBP_QUALITY_STEPS = [0.84, 0.76, 0.68] as const;

export interface PreparedPageImage {
  src: string;
  alt: string;
  naturalWidth: number;
  naturalHeight: number;
}

/**
 * Rasterises an image locally before it enters note data. This accepts large
 * Windows Explorer drops, downsizes them if necessary, and persists only a
 * bounded WebP data URL (never a remote path or SVG).
 */
export async function preparePageImage(file: File): Promise<PreparedPageImage> {
  if (!SUPPORTED_IMAGE_TYPES.has(file.type) && !SUPPORTED_EXTENSIONS.test(file.name)) {
    throw new Error("Choose a PNG, JPEG, WebP, GIF or AVIF image.");
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This image could not be decoded. Try exporting it as PNG, JPEG or WebP.");
  }

  try {
    const naturalWidth = bitmap.width;
    const naturalHeight = bitmap.height;
    let scale = Math.min(1, 4096 / bitmap.width, 4096 / bitmap.height);
    const canvas = document.createElement("canvas");

    for (let attempt = 0; attempt < 18; attempt += 1) {
      if (attempt > 0 && attempt % WEBP_QUALITY_STEPS.length === 0) scale *= 0.82;
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare this image.");
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const quality = WEBP_QUALITY_STEPS[attempt % WEBP_QUALITY_STEPS.length] ?? 0.68;
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => result ? resolve(result) : reject(new Error("Could not encode this image.")),
          "image/webp",
          quality,
        );
      });
      if (blob.size <= 0) continue;

      const src = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Could not read the prepared image."));
        reader.onload = () => typeof reader.result === "string"
          ? resolve(reader.result)
          : reject(new Error("Could not read the prepared image."));
        reader.readAsDataURL(blob);
      });
      if (src.length <= MAX_NOTE_PAGE_IMAGE_DATA_URL_LENGTH) {
        return { src, alt: file.name.slice(0, 255), naturalWidth, naturalHeight };
      }
    }

    throw new Error("This image could not be compressed enough. Try a smaller or less detailed image.");
  } finally {
    bitmap.close();
  }
}

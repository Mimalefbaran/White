import type { NotePageImage } from "@kos/domain";

export type PageImageLayerAction =
  | "bring-to-front"
  | "bring-forward"
  | "send-backward"
  | "send-to-back";

/** Return the back-to-front index of a freely positioned image. */
export function getPageImageLayerIndex(images: NotePageImage[], imageId: string): number {
  return images.filter((image) => !image.banner).findIndex((image) => image.id === imageId);
}

/**
 * Reorder only free-positioned images. Banner slots stay fixed in the persisted
 * array, while the relative order of movable images becomes their z-order.
 */
export function reorderPageImageLayers(
  images: NotePageImage[],
  imageId: string,
  action: PageImageLayerAction,
): NotePageImage[] {
  const freeImages = images.filter((image) => !image.banner);
  const from = freeImages.findIndex((image) => image.id === imageId);
  if (from < 0) return images;

  let to = from;
  if (action === "bring-to-front") to = freeImages.length - 1;
  else if (action === "bring-forward") to = Math.min(freeImages.length - 1, from + 1);
  else if (action === "send-backward") to = Math.max(0, from - 1);
  else if (action === "send-to-back") to = 0;
  if (to === from) return images;

  const reordered = [...freeImages];
  const [moved] = reordered.splice(from, 1);
  if (!moved) return images;
  reordered.splice(to, 0, moved);

  let freeIndex = 0;
  return images.map((image) => image.banner ? image : reordered[freeIndex++]!);
}

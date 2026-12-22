import type { NotePageImage } from "@kos/domain";

export type PageImageLayerAction =
  | "bring-to-front"
  | "bring-forward"
  | "send-backward"
  | "send-to-back";

export type PageImageAlignment =
  | "left" | "center-horizontal" | "right"
  | "top" | "center-vertical" | "bottom";

export function getPageImageLayerIndex(images: NotePageImage[], imageId: string): number {
  return images.filter((image) => !image.banner).findIndex((image) => image.id === imageId);
}

export function reorderPageImageLayers(
  images: NotePageImage[],
  imageId: string,
  action: PageImageLayerAction,
): NotePageImage[] {
  const freeImages = images.filter((image) => !image.banner);
  const from = freeImages.findIndex((image) => image.id === imageId);
  if (from < 0 || freeImages[from]?.locked) return images;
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

export function setPageImageGroup(
  images: NotePageImage[],
  imageIds: string[],
  groupId?: string,
): NotePageImage[] {
  const ids = new Set(imageIds);
  if (ids.size < 2) return images;
  return images.map((image) => {
    if (!ids.has(image.id) || image.banner || image.locked) return image;
    const next = { ...image };
    if (groupId) next.groupId = groupId;
    else delete next.groupId;
    return next;
  });
}

export function alignPageImages(
  images: NotePageImage[],
  imageIds: string[],
  alignment: PageImageAlignment,
): NotePageImage[] {
  const ids = new Set(imageIds);
  const selected = images.filter((image) => ids.has(image.id) && !image.banner && !image.locked);
  if (selected.length < 2) return images;
  const left = Math.min(...selected.map((image) => image.x));
  const right = Math.max(...selected.map((image) => image.x + image.width));
  const top = Math.min(...selected.map((image) => image.y));
  const bottom = Math.max(...selected.map((image) => image.y + image.height));
  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2;
  return images.map((image) => {
    if (!ids.has(image.id) || image.banner || image.locked) return image;
    if (alignment === "left") return { ...image, x: left };
    if (alignment === "right") return { ...image, x: right - image.width };
    if (alignment === "center-horizontal") return { ...image, x: centerX - image.width / 2 };
    if (alignment === "top") return { ...image, y: top };
    if (alignment === "bottom") return { ...image, y: bottom - image.height };
    return { ...image, y: centerY - image.height / 2 };
  });
}

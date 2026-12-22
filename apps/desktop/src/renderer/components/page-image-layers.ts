import type { NotePageImage } from "@kos/domain";

export type PageImageLayerAction =
  | "bring-to-front"
  | "bring-forward"
  | "send-backward"
  | "send-to-back";

export type PageImageAlignment =
  | "left" | "center-horizontal" | "right"
  | "top" | "center-vertical" | "bottom";

/** Array order is back-to-front; banners are excluded from the movable stack. */
export function getPageImageLayerIndex(images: NotePageImage[], imageId: string): number {
  return images.filter((image) => !image.banner).findIndex((image) => image.id === imageId);
}

/** Selecting one member of a group selects the entire group as one object. */
export function expandPageImageSelection(images: NotePageImage[], imageIds: string[]): string[] {
  const selected = new Set(imageIds);
  const groupIds = new Set(
    images.filter((image) => selected.has(image.id) && !image.banner && image.groupId).map((image) => image.groupId!),
  );
  for (const image of images) {
    if (!image.banner && image.groupId && groupIds.has(image.groupId)) selected.add(image.id);
  }
  return images.filter((image) => selected.has(image.id)).map((image) => image.id);
}

/**
 * Reorders a group as one layer-stack unit. Banner slots remain fixed, while
 * the relative order of items inside each group is preserved.
 */
export function reorderPageImageLayers(
  images: NotePageImage[],
  imageId: string,
  action: PageImageLayerAction,
): NotePageImage[] {
  const freeImages = images.filter((image) => !image.banner);
  const target = freeImages.find((image) => image.id === imageId);
  if (!target || target.locked) return images;

  const units: NotePageImage[][] = [];
  const seenGroups = new Set<string>();
  for (const image of freeImages) {
    if (!image.groupId) {
      units.push([image]);
      continue;
    }
    if (seenGroups.has(image.groupId)) continue;
    seenGroups.add(image.groupId);
    units.push(freeImages.filter((candidate) => candidate.groupId === image.groupId));
  }

  const from = units.findIndex((unit) => unit.some((image) => image.id === imageId));
  const unit = units[from];
  if (from < 0 || !unit || unit.some((image) => image.locked)) return images;

  let to = from;
  if (action === "bring-to-front") to = units.length - 1;
  else if (action === "bring-forward") to = Math.min(units.length - 1, from + 1);
  else if (action === "send-backward") to = Math.max(0, from - 1);
  else if (action === "send-to-back") to = 0;
  if (to === from) return images;

  const reordered = [...units];
  const [moved] = reordered.splice(from, 1);
  if (!moved) return images;
  reordered.splice(to, 0, moved);
  const flattened = reordered.flat();
  let freeIndex = 0;
  return images.map((image) => image.banner ? image : flattened[freeIndex++]!);
}

export function setPageImageGroup(
  images: NotePageImage[],
  imageIds: string[],
  groupId?: string,
): NotePageImage[] {
  const ids = new Set(imageIds);
  const movable = images.filter((image) => ids.has(image.id) && !image.banner && !image.locked);
  if (groupId && movable.length < 2) return images;
  if (movable.length === 0) return images;
  const movableIds = new Set(movable.map((image) => image.id));
  const updated = images.map((image) => {
    if (!movableIds.has(image.id)) return image;
    const next = { ...image };
    if (groupId) next.groupId = groupId;
    else delete next.groupId;
    return next;
  });
  if (!groupId) return updated;

  // Keep the new group contiguous in the free-image stack while preserving
  // banner slots and the relative order of selected members.
  const freeImages = updated.filter((image) => !image.banner);
  const firstGroupIndex = freeImages.findIndex((image) => image.groupId === groupId);
  const groupedIds = new Set(freeImages.filter((image) => image.groupId === groupId).map((image) => image.id));
  const groupedImages = freeImages.filter((image) => groupedIds.has(image.id));
  const compactedFreeImages: NotePageImage[] = [];
  freeImages.forEach((image, index) => {
    if (index === firstGroupIndex) compactedFreeImages.push(...groupedImages);
    if (!groupedIds.has(image.id)) compactedFreeImages.push(image);
  });
  let freeIndex = 0;
  return updated.map((image) => image.banner ? image : compactedFreeImages[freeIndex++]!);
}

/** Aligns selected objects; grouped images move by a shared offset, not independently. */
export function alignPageImages(
  images: NotePageImage[],
  imageIds: string[],
  alignment: PageImageAlignment,
): NotePageImage[] {
  const ids = new Set(expandPageImageSelection(images, imageIds));
  const lockedGroups = new Set(
    images.filter((image) => image.groupId && image.locked).map((image) => image.groupId!),
  );
  const movable = images.filter((image) =>
    ids.has(image.id) && !image.banner && !image.locked &&
    (!image.groupId || !lockedGroups.has(image.groupId))
  );
  const units: NotePageImage[][] = [];
  const seenGroups = new Set<string>();
  for (const image of movable) {
    if (!image.groupId) {
      units.push([image]);
      continue;
    }
    if (seenGroups.has(image.groupId)) continue;
    seenGroups.add(image.groupId);
    units.push(movable.filter((candidate) => candidate.groupId === image.groupId));
  }
  if (units.length < 2) return images;

  const bounds = units.map((members) => ({
    members,
    left: Math.min(...members.map((image) => image.x)),
    right: Math.max(...members.map((image) => image.x + image.width)),
    top: Math.min(...members.map((image) => image.y)),
    bottom: Math.max(...members.map((image) => image.y + image.height)),
  }));
  const left = Math.min(...bounds.map((item) => item.left));
  const right = Math.max(...bounds.map((item) => item.right));
  const top = Math.min(...bounds.map((item) => item.top));
  const bottom = Math.max(...bounds.map((item) => item.bottom));
  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2;
  const offsets = new Map<string, { x: number; y: number }>();

  for (const item of bounds) {
    const dx = alignment === "left" ? left - item.left
      : alignment === "right" ? right - item.right
        : alignment === "center-horizontal" ? centerX - (item.left + item.right) / 2
          : 0;
    const dy = alignment === "top" ? top - item.top
      : alignment === "bottom" ? bottom - item.bottom
        : alignment === "center-vertical" ? centerY - (item.top + item.bottom) / 2
          : 0;
    for (const member of item.members) offsets.set(member.id, { x: dx, y: dy });
  }

  return images.map((image) => {
    const offset = offsets.get(image.id);
    return offset && (offset.x !== 0 || offset.y !== 0)
      ? { ...image, x: image.x + offset.x, y: image.y + offset.y }
      : image;
  });
}

/** Removes orphaned group IDs after a member is deleted or converted to a banner. */
export function normalizePageImageGroups(images: NotePageImage[]): NotePageImage[] {
  const counts = new Map<string, number>();
  for (const image of images) {
    if (!image.banner && image.groupId) counts.set(image.groupId, (counts.get(image.groupId) ?? 0) + 1);
  }
  const orphaned = new Set(
    [...counts.entries()].filter(([, count]) => count < 2).map(([groupId]) => groupId),
  );
  const hasBannerGroups = images.some((image) => image.banner && image.groupId);
  if (orphaned.size === 0 && !hasBannerGroups) return images;
  return images.map((image) => {
    if (!image.groupId || (!image.banner && !orphaned.has(image.groupId))) return image;
    const { groupId: _groupId, ...ungrouped } = image;
    return ungrouped;
  });
}

export interface PageImageLayerPosition {
  /** Zero-based unit position in the back-to-front stack. */
  index: number;
  /** Number of movable layer units. */
  count: number;
  /** True when any member of this unit is locked. */
  locked: boolean;
}

export function getPageImageLayerPosition(
  images: NotePageImage[],
  imageId: string,
): PageImageLayerPosition | null {
  const freeImages = images.filter((image) => !image.banner);
  const target = freeImages.find((image) => image.id === imageId);
  if (!target) return null;
  const units: NotePageImage[][] = [];
  const seenGroups = new Set<string>();
  for (const image of freeImages) {
    if (!image.groupId) {
      units.push([image]);
      continue;
    }
    if (seenGroups.has(image.groupId)) continue;
    seenGroups.add(image.groupId);
    units.push(freeImages.filter((candidate) => candidate.groupId === image.groupId));
  }
  const index = units.findIndex((unit) => unit.some((image) => image.id === imageId));
  const unit = units[index];
  return unit ? { index, count: units.length, locked: unit.some((image) => image.locked) } : null;
}

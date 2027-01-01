import {
  NOTE_PAGE_IMAGE_BORDER_RADIUS_MAX_RATIO,
  type NotePageImageBorderRadius,
} from "@kos/domain";

export const DEFAULT_PAGE_IMAGE_BORDER_RADIUS = 1;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** Keep every corner below a quarter of the shorter frame edge. */
export function getMaxPageImageBorderRadius(width: number, height: number): number {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 1;
  return Math.max(
    DEFAULT_PAGE_IMAGE_BORDER_RADIUS,
    Math.floor(Math.min(safeWidth, safeHeight) * NOTE_PAGE_IMAGE_BORDER_RADIUS_MAX_RATIO),
  );
}

/** Normalize legacy/malformed optional values and enforce the current frame's radius ceiling. */
export function normalizePageImageBorderRadius(
  radius: NotePageImageBorderRadius | undefined,
  width: number,
  height: number,
): NotePageImageBorderRadius {
  const maximum = getMaxPageImageBorderRadius(width, height);
  const normalize = (value: number | undefined) =>
    clamp(typeof value === "number" && Number.isFinite(value) ? value : DEFAULT_PAGE_IMAGE_BORDER_RADIUS, 0, maximum);

  return {
    topLeft: normalize(radius?.topLeft),
    topRight: normalize(radius?.topRight),
    bottomRight: normalize(radius?.bottomRight),
    bottomLeft: normalize(radius?.bottomLeft),
  };
}

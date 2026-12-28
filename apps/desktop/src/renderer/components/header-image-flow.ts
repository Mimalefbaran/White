import type { NotePageImage } from "@kos/domain";
import {
  estimatePageImageCaptionHeight,
  PAGE_IMAGE_CAPTION_GAP,
} from "./page-image-text-flow";
import { MIN_READABLE_LANE, PAGE_IMAGE_GAP, type ImageGap } from "./page-image-spacing";

export interface HeaderFlowPoint {
  left: number;
  top: number;
}

export interface HeaderFlowRect extends HeaderFlowPoint {
  width: number;
  height: number;
}

export interface HeaderFlowLayout {
  /** Left offset from the normal note-content column. */
  left: number;
  width: number;
  /** Push the full header below an image if no readable horizontal lane exists. */
  topOffset: number;
  titleFontSize: number;
}

const MAX_TITLE_SIZE = 48;

/**
 * Choose a clear horizontal lane for the complete header. Images that overlap
 * any part of the header's vertical band reserve their own x interval plus an
 * optical gap. If no lane is wide enough for the title and property chips,
 * move the whole header below the lowest colliding image.
 */
export function calculateHeaderFlowLayout(
  images: readonly NotePageImage[],
  page: HeaderFlowPoint,
  container: HeaderFlowRect,
  spacing: number | ImageGap = PAGE_IMAGE_GAP,
  /** Space the header already has above its first visible element. */
  leading = 0,
): HeaderFlowLayout {
  const inline = typeof spacing === "number" ? spacing : spacing.inline;
  if (container.width <= 0 || container.height <= 0) {
    return { left: 0, width: Math.max(0, container.width), topOffset: 0, titleFontSize: MAX_TITLE_SIZE };
  }

  const containerRight = container.left + container.width;
  const containerBottom = container.top + container.height;
  const blocked = images
    .map((image) => {
      const top = page.top + image.y;
      const captionHeight = estimatePageImageCaptionHeight(image);
      const imageLeft = page.left + image.x;
      const bottom = top + image.height +
        (captionHeight > 0 ? PAGE_IMAGE_CAPTION_GAP + captionHeight : 0);
      const left = Math.max(container.left, imageLeft - inline);
      const right = Math.min(containerRight, imageLeft + image.width + inline);

      if (right <= left || bottom <= container.top || top >= containerBottom) return null;
      return { left, right, bottom, clearance: bottom + inline };
    })
    .filter((item): item is { left: number; right: number; bottom: number; clearance: number } => item !== null);

  if (blocked.length === 0) {
    return {
      left: 0,
      width: container.width,
      topOffset: 0,
      titleFontSize: MAX_TITLE_SIZE,
    };
  }

  // Treat the centre as a stable exclusion zone. Without this rule,
  // a centred image can alternate between a left lane, a right lane and
  // the below-image layout as its position changes by only a few pixels.
  const containerCenter = container.left + container.width / 2;
  const crossesContainerCenter = blocked.some(
    (item) => item.left <= containerCenter && item.right >= containerCenter,
  );
  if (crossesContainerCenter) {
    const lowestClearance = Math.max(...blocked.map((item) => item.clearance));
    return {
      left: 0,
      width: container.width,
      topOffset: Math.max(0, lowestClearance - container.top - leading),
      titleFontSize: MAX_TITLE_SIZE,
    };
  }

  const intervals = blocked
    .map(({ left, right }) => ({ left, right }))
    .sort((a, b) => a.left - b.left);

  const merged: Array<{ left: number; right: number }> = [];
  for (const interval of intervals) {
    const previous = merged[merged.length - 1];
    if (previous && interval.left <= previous.right) {
      previous.right = Math.max(previous.right, interval.right);
    } else {
      merged.push({ ...interval });
    }
  }

  const free: Array<{ left: number; right: number }> = [];
  let cursor = container.left;
  for (const interval of merged) {
    if (interval.left > cursor) free.push({ left: cursor, right: interval.left });
    cursor = Math.max(cursor, interval.right);
  }
  if (cursor < containerRight) free.push({ left: cursor, right: containerRight });

  const best = free
    .map((interval) => ({ ...interval, width: interval.right - interval.left }))
    .sort((a, b) => b.width - a.width)[0];

  // The header uses the same readable lane as the body, so both move together.
  if (best && best.width >= MIN_READABLE_LANE) {
    return {
      left: best.left - container.left,
      width: best.width,
      topOffset: 0,
      titleFontSize: MAX_TITLE_SIZE,
    };
  }

  const lowestClearance = Math.max(...blocked.map((item) => item.clearance));
  return {
    left: 0,
    width: container.width,
    topOffset: Math.max(0, lowestClearance - container.top - leading),
    titleFontSize: MAX_TITLE_SIZE,
  };
}

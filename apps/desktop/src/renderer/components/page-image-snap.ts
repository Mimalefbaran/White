import type { NotePageImage } from "@kos/domain";

export type PageImageSnapZone = "vertical-left" | "horizontal" | "vertical-right";

export interface PageImageSnapBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Resolve the three edge targets shown while a free-positioned image is dragged. */
export function getPageImageSnapZone(
  clientX: number,
  clientY: number,
  bounds: PageImageSnapBounds,
): PageImageSnapZone | null {
  const right = bounds.left + bounds.width;
  const bottom = bounds.top + bounds.height;
  if (
    clientX < bounds.left ||
    clientX > right ||
    clientY < bounds.top ||
    clientY > bottom
  ) return null;

  const edgeWidth = Math.min(64, bounds.width * 0.12);
  const bottomHeight = Math.min(72, bounds.height * 0.12);
  const centerStart = bounds.left + bounds.width * 0.29;
  const centerEnd = bounds.left + bounds.width * 0.71;

  // The middle bottom target wins over the side targets at the lower corners.
  if (
    clientY >= bottom - bottomHeight &&
    clientX >= centerStart &&
    clientX <= centerEnd
  ) return "horizontal";

  if (clientX <= bounds.left + edgeWidth) return "vertical-left";
  if (clientX >= right - edgeWidth) return "vertical-right";
  return null;
}

/** Convert the dragged frame to a banner-sized frame without changing its crop. */
export function snapPageImageToZone(
  image: NotePageImage,
  zone: PageImageSnapZone,
  pageWidth: number,
  viewportHeight: number,
): NotePageImage {
  const safePageWidth = Math.max(32, Math.min(8192, Math.round(pageWidth)));
  const safeHeight = Math.max(32, Math.min(8192, Math.round(viewportHeight)));

  if (zone === "horizontal") {
    return {
      ...image,
      x: 0,
      y: 0,
      width: safePageWidth,
      height: 250,
    };
  }

  const verticalWidth = Math.max(
    32,
    Math.min(safePageWidth, 560, Math.round(safePageWidth * 0.4)),
  );
  return {
    ...image,
    x: zone === "vertical-left" ? 0 : safePageWidth - verticalWidth,
    y: 0,
    width: verticalWidth,
    height: safeHeight,
  };
}

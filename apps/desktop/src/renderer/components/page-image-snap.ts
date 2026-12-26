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
  const topHeight = Math.min(72, bounds.height * 0.12);
  const centerStart = bounds.left + bounds.width * 0.4;
  const centerEnd = bounds.left + bounds.width * 0.6;

  // The horizontal target is centred on the top edge, matching the banner header.
  if (
    clientY <= bounds.top + topHeight &&
    clientX >= centerStart &&
    clientX <= centerEnd
  ) return "horizontal";

  if (clientX <= bounds.left + edgeWidth) return "vertical-left";
  if (clientX >= right - edgeWidth) return "vertical-right";
  return null;
}

/** Convert the dragged frame to a banner-sized, locked frame without changing its crop. */
export function snapPageImageToZone(
  image: NotePageImage,
  zone: PageImageSnapZone,
  pageWidth: number,
  viewportHeight: number,
  viewportWidth = pageWidth,
): NotePageImage {
  const safePageWidth = Math.max(32, Math.min(8192, Math.round(pageWidth)));
  const safeHeight = Math.max(32, Math.min(8192, Math.round(viewportHeight)));
  const safeViewportWidth = Math.max(32, Math.min(8192, Math.round(viewportWidth)));

  if (zone === "horizontal") {
    return {
      ...image,
      x: 0,
      y: 0,
      width: safePageWidth,
      height: 250,
      banner: { layout: "horizontal" },
    };
  }

  const verticalWidth = safeViewportWidth <= 560
    ? 120
    : safeViewportWidth <= 900
      ? Math.min(200, Math.max(160, Math.round(safeViewportWidth * 0.22)))
      : 233;
  const width = Math.min(safePageWidth, verticalWidth);
  return {
    ...image,
    x: zone === "vertical-left" ? 0 : safePageWidth - width,
    y: 0,
    width,
    height: safeHeight,
    banner: {
      layout: "vertical",
      side: zone === "vertical-left" ? "left" : "right",
    },
  };
}

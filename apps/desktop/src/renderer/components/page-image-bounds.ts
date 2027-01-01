export interface PageImageBoundsInput {
  pageLeft: number;
  pageWidth: number;
  pageHeight: number;
  mainLeft: number;
  mainClientLeft: number;
  mainClientWidth: number;
}

export interface PageImageBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Right and bottom edges of the available page area, in page coordinates. */
  rightEdge: number;
  bottomEdge: number;
}

/**
 * Returns a render-only horizontal position that keeps a frame inside the
 * visible main column. The persisted image.x is deliberately not modified:
 * widening the window restores the original position automatically.
 */
export function clampPageImageX(
  imageX: number,
  bounds: PageImageBounds,
): number {
  return Math.min(bounds.maxX, Math.max(bounds.minX, imageX));
}

/**
 * Computes the render-only X coordinate used by PageImageElement. The note
 * text-flow calculator must use the same constrained position so the text
 * never wraps around a stale stored coordinate on a narrow viewport.
 */
export function getRenderedPageImageX(
  imageX: number,
  imageWidth: number,
  imageHeight: number,
  input: PageImageBoundsInput,
): number {
  return clampPageImageX(
    imageX,
    calculatePageImageBounds(imageWidth, imageHeight, input),
  );
}

/**
 * Returns the image frame limits in .page coordinates.
 * X is constrained by the visible .main client area; Y is constrained by
 * the scrollable page content so images can still be placed below the fold.
 */
export function calculatePageImageBounds(
  imageWidth: number,
  imageHeight: number,
  input: PageImageBoundsInput,
): PageImageBounds {
  const mainContentLeft = input.mainLeft + input.mainClientLeft;
  const mainContentRight = mainContentLeft + input.mainClientWidth;
  const minX = Math.max(0, mainContentLeft - input.pageLeft);
  const maxRight = Math.min(
    input.pageWidth,
    mainContentRight - input.pageLeft,
  );

  return {
    minX,
    maxX: Math.max(minX, maxRight - imageWidth),
    minY: 0,
    maxY: Math.max(0, input.pageHeight - imageHeight),
    rightEdge: maxRight,
    bottomEdge: input.pageHeight,
  };
}

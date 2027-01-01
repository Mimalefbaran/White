/**
 * Computes render-only bounds for a page image.
 *
 * This module intentionally contains plain JavaScript: the renderer can
 * execute it directly even when a development-server transform is bypassed.
 * Its TypeScript contract lives in the adjacent .d.ts file.
 */

export function clampPageImageX(imageX, bounds) {
  return Math.min(bounds.maxX, Math.max(bounds.minX, imageX));
}

export function getRenderedPageImageX(imageX, imageWidth, imageHeight, input) {
  return clampPageImageX(
    imageX,
    calculatePageImageBounds(imageWidth, imageHeight, input),
  );
}

export function calculatePageImageBounds(imageWidth, imageHeight, input) {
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

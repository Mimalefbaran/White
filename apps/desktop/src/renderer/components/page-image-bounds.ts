/**
 * Render-only image bounds helpers.
 *
 * Keep this module valid JavaScript as well as TypeScript. It is consumed by
 * the renderer and can be served directly by lightweight development hosts.
 *
 * @typedef {Object} PageImageBoundsInput
 * @property {number} pageLeft
 * @property {number} pageWidth
 * @property {number} pageHeight
 * @property {number} mainLeft
 * @property {number} mainClientLeft
 * @property {number} mainClientWidth
 *
 * @typedef {Object} PageImageBounds
 * @property {number} minX
 * @property {number} maxX
 * @property {number} minY
 * @property {number} maxY
 * @property {number} rightEdge
 * @property {number} bottomEdge
 */

/**
 * @param {number} imageX
 * @param {PageImageBounds} bounds
 * @returns {number}
 */
export function clampPageImageX(imageX, bounds) {
  return Math.min(bounds.maxX, Math.max(bounds.minX, imageX));
}

/**
 * @param {number} imageX
 * @param {number} imageWidth
 * @param {number} imageHeight
 * @param {PageImageBoundsInput} input
 * @returns {number}
 */
export function getRenderedPageImageX(imageX, imageWidth, imageHeight, input) {
  return clampPageImageX(
    imageX,
    calculatePageImageBounds(imageWidth, imageHeight, input),
  );
}

/**
 * Returns the image frame limits in .page coordinates.
 * X is constrained by the visible .main client area; Y is constrained by
 * the scrollable page content so images can still be placed below the fold.
 *
 * @param {number} imageWidth
 * @param {number} imageHeight
 * @param {PageImageBoundsInput} input
 * @returns {PageImageBounds}
 */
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

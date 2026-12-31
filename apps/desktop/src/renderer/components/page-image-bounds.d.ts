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

export function clampPageImageX(imageX: number, bounds: PageImageBounds): number;

export function getRenderedPageImageX(
  imageX: number,
  imageWidth: number,
  imageHeight: number,
  input: PageImageBoundsInput,
): number;

export function calculatePageImageBounds(
  imageWidth: number,
  imageHeight: number,
  input: PageImageBoundsInput,
): PageImageBounds;

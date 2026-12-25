import type { NotePageImage } from "@kos/domain";

export interface PageFlowRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PageImageTextWrap {
  /** Stable identity for the one combined float per side. */
  id: string;
  side: "left" | "right";
  /** Width of the float box; shapeOutside describes its active vertical regions. */
  width: number;
  /** Height from the first ProseMirror line through the last image interval. */
  height: number;
  /** One continuous polygon combines every image exclusion on this side. */
  shapeOutside: string;
}

interface ExclusionRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface SideImageRect extends ExclusionRect {
  /** Width this image would occupy if it had an individual float. */
  boxWidth: number;
  /** Right-side clear strip between the image and the text-column edge. */
  rightInset: number;
}

const DEFAULT_TEXT_GAP = 22;
export const PAGE_IMAGE_CAPTION_GAP = 8;
const PAGE_IMAGE_CAPTION_LINE_HEIGHT = 19;
const PAGE_IMAGE_CAPTION_AVERAGE_CHARACTER_WIDTH = 7;

const MIN_TEXT_WRAP_LANE_WIDTH = 360;

/** Estimates the caption's wrapped height using the same width and line height as its renderer. */
export function estimatePageImageCaptionHeight(
  image: Pick<NotePageImage, "caption" | "width">,
): number {
  const caption = image.caption?.trim();
  if (!caption) return 0;

  const charactersPerLine = Math.max(
    1,
    Math.floor(image.width / PAGE_IMAGE_CAPTION_AVERAGE_CHARACTER_WIDTH),
  );
  const lines = caption.split(/\r?\n/).reduce(
    (total, line) => total + Math.max(1, Math.ceil(line.length / charactersPerLine)),
    0,
  );
  return lines * PAGE_IMAGE_CAPTION_LINE_HEIGHT;
}

/**
 * Turns all Y intervals into one connected polygon. The polygon follows the
 * visible image edge at each interval and uses a zero-width bridge along the
 * float's outer edge while moving through clear vertical gaps. This keeps the
 * gap between staggered images available to text without relying on multiple
 * independent subpaths (which some layout engines treat as separate regions).
 */
function exclusionPolygon(
  rectangles: readonly ExclusionRect[],
  side: "left" | "right",
  width: number,
): string {
  const valid = rectangles.filter((rect) =>
    rect.right > rect.left && rect.bottom > rect.top,
  );
  if (valid.length === 0 || width <= 0) return "none";

  const boundaries = [...new Set(valid.flatMap((rect) => [rect.top, rect.bottom]))]
    .sort((a, b) => a - b);
  const bands: Array<{ top: number; bottom: number; left: number; right: number }> = [];

  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const top = boundaries[index] as number;
    const bottom = boundaries[index + 1] as number;
    if (bottom <= top) continue;

    const active = valid.filter((rect) => rect.top < bottom && rect.bottom > top);
    if (active.length === 0) continue;

    // A single polygon cannot express disjoint horizontal islands in one
    // scanline. Use their bounding interval for that short overlap only, while
    // retaining every clear vertical gap between separate image intervals.
    const band = side === "left"
      ? {
          top,
          bottom,
          left: 0,
          right: Math.min(width, Math.max(...active.map((rect) => rect.right))),
        }
      : {
          top,
          bottom,
          left: Math.max(0, Math.min(...active.map((rect) => rect.left))),
          right: width,
        };

    if (band.right <= band.left) continue;
    const previous = bands[bands.length - 1];
    if (previous && previous.bottom === band.top &&
        previous.left === band.left && previous.right === band.right) {
      previous.bottom = band.bottom;
    } else {
      bands.push(band);
    }
  }

  if (bands.length === 0) return "none";

  const points: Array<{ x: number; y: number }> = [];
  const first = bands[0] as typeof bands[number];

  if (side === "left") {
    points.push({ x: 0, y: first.top }, { x: first.right, y: first.top });
    for (let index = 0; index < bands.length; index += 1) {
      const current = bands[index] as typeof bands[number];
      points.push({ x: current.right, y: current.bottom });
      const next = bands[index + 1];
      if (next) {
        // Travel along the outer left edge; the connector has zero area.
        points.push({ x: 0, y: next.top }, { x: next.right, y: next.top });
      }
    }
    points.push({ x: 0, y: first.top });
  } else {
    points.push({ x: first.left, y: first.top }, { x: width, y: first.top });
    for (let index = 0; index < bands.length; index += 1) {
      const current = bands[index] as typeof bands[number];
      points.push({ x: width, y: current.bottom }, { x: current.left, y: current.bottom });
      const next = bands[index + 1];
      if (next) {
        // Travel along the outer right edge; the connector has zero area.
        points.push(
          { x: width, y: next.top },
          { x: next.left, y: next.top },
          { x: width, y: next.top },
        );
      }
    }
    const last = bands[bands.length - 1] as typeof bands[number];
    points.push({ x: width, y: last.bottom }, { x: width, y: first.top });
  }

  // Remove adjacent duplicate vertices to keep the polygon compact.
  const compact = points.filter((point, index) => {
    const previous = points[index - 1];
    return !previous || previous.x !== point.x || previous.y !== point.y;
  });
  const vertices = compact.slice(0, -1).map(({ x, y }) => `${x}px ${y}px`);
  return vertices.length >= 3 ? `polygon(evenodd, ${vertices.join(", ")})` : "none";
}

function makeWrap(
  side: "left" | "right",
  rectangles: readonly ExclusionRect[],
  width: number,
  height: number,
): PageImageTextWrap | null {
  const shapeOutside = exclusionPolygon(rectangles, side, width);
  if (shapeOutside === "none" || width <= 0) return null;

  return {
    id: `page-image-text-wrap:${side}`,
    side,
    width,
    height,
    shapeOutside,
  };
}

function fullWidthBreak(
  intervals: readonly ExclusionRect[],
  textWidth: number,
  height: number,
): PageImageTextWrap[] {
  const rectangles = intervals
    .filter((interval) => interval.bottom > interval.top)
    .map((interval) => ({
      top: interval.top,
      bottom: interval.bottom,
      left: 0,
      right: textWidth,
    }));
  const wrap = makeWrap("left", rectangles, textWidth, height);
  return wrap ? [wrap] : [];
}

/**
 * Converts page-relative image frames into at most one CSS float per side,
 * positioned inside the actual ProseMirror root.
 *
 * The old implementation inserted one float widget for every image. Browsers
 * laid those widgets out as independent floats at the same text position:
 * floats on the same side displaced one another, while a later centred image
 * could overlap text already flowing around an earlier float.
 *
 * This implementation sweeps all image rectangles into two connected polygons.
 * Their transparent gaps remain available to text, and a centre/full-width
 * image fills both paths over only its own Y range.
 */
export function calculatePageImageTextWraps(
  images: readonly NotePageImage[],
  page: PageFlowRect,
  text: PageFlowRect,
  gap = DEFAULT_TEXT_GAP,
): PageImageTextWrap[] {
  if (text.width <= 0 || gap < 0) return [];

  const textRight = text.left + text.width;
  const textCenter = text.left + text.width / 2;
  const leftImages: SideImageRect[] = [];
  const rightImages: SideImageRect[] = [];
  const breakIntervals: ExclusionRect[] = [];
  let height = 0;

  for (const image of images) {
    const imageLeft = page.left + image.x;
    const imageRight = imageLeft + image.width;
    const imageTop = page.top + image.y;
    const captionHeight = estimatePageImageCaptionHeight(image);
    const captionBlockHeight = captionHeight > 0
      ? PAGE_IMAGE_CAPTION_GAP + captionHeight
      : 0;
    const imageBottom = imageTop + image.height + captionBlockHeight;

    const overlapLeft = Math.max(text.left, imageLeft);
    const overlapRight = Math.min(textRight, imageRight);
    const overlapWidth = overlapRight - overlapLeft;

    // Ignore frames that are outside the reading column or finish above it.
    if (overlapWidth <= 0 || imageBottom <= text.top) continue;

    const top = Math.max(0, imageTop - text.top - gap);
    const bottom = Math.max(0, imageBottom - text.top + gap);
    if (bottom <= top) continue;
    height = Math.max(height, bottom);

    // Centre-crossing and near-full-width images are editorial breaks. Both
    // side polygons will be filled over this interval, creating one clear row.
    const centerTolerance = Math.max(gap * 2, text.width * 0.08);
    const imageCenter = (imageLeft + imageRight) / 2;
    const isCentered =
      imageLeft < textCenter &&
      imageRight > textCenter &&
      Math.abs(imageCenter - textCenter) <= centerTolerance;

    if (overlapWidth >= text.width - gap * 2 || isCentered) {
      breakIntervals.push({ top, bottom, left: 0, right: text.width });
      continue;
    }

    const side = (overlapLeft + overlapRight) / 2 <= textCenter ? "left" : "right";

    if (side === "left") {
      const boxWidth = Math.min(text.width, overlapRight - text.left + gap);
      const left = Math.max(0, overlapLeft - text.left - gap);
      leftImages.push({
        top,
        bottom,
        left,
        right: boxWidth,
        boxWidth,
        rightInset: 0,
      });
    } else {
      const boxWidth = Math.min(text.width, textRight - overlapLeft + gap);
      const rightInset = Math.max(0, textRight - overlapRight - gap);
      rightImages.push({
        top,
        bottom,
        left: 0,
        right: Math.max(0, boxWidth - rightInset),
        boxWidth,
        rightInset,
      });
    }
  }

  if (height <= 0) return [];

  const maxLeftBox = Math.max(0, ...leftImages.map((image) => image.boxWidth));
  const maxRightBox = Math.max(0, ...rightImages.map((image) => image.boxWidth));

  // When both sides leave less than a readable lane at the same Y, turn just
  // that overlap into a full-width break instead of squeezing text between them.
  const sideBoundaries = [...new Set([
    ...leftImages.flatMap((image) => [image.top, image.bottom]),
    ...rightImages.flatMap((image) => [image.top, image.bottom]),
  ])].sort((a, b) => a - b);

  for (let index = 0; index < sideBoundaries.length - 1; index += 1) {
    const top = sideBoundaries[index] as number;
    const bottom = sideBoundaries[index + 1] as number;
    if (bottom <= top) continue;

    const leftWidth = leftImages.reduce((maximum, image) =>
      image.top < bottom && image.bottom > top
        ? Math.max(maximum, image.right - image.left)
        : maximum,
    0);
    const rightWidth = rightImages.reduce((maximum, image) =>
      image.top < bottom && image.bottom > top
        ? Math.max(maximum, image.right - image.left)
        : maximum,
    0);

    if (text.width - leftWidth - rightWidth < MIN_TEXT_WRAP_LANE_WIDTH) {
      breakIntervals.push({ top, bottom, left: 0, right: text.width });
    }
  }

  if (breakIntervals.length > 0) {
    // Two floats meet at the column centre. Each covers its own half (or more
    // when required by a side image), so the combined paths make a true
    // full-width break without two full-width floats displacing one another.
    if (maxLeftBox + maxRightBox > text.width) {
      return fullWidthBreak(
        [
          ...leftImages,
          ...rightImages,
          ...breakIntervals,
        ],
        text.width,
        height,
      );
    }

    const leftBoxWidth = Math.min(
      Math.max(text.width / 2, maxLeftBox),
      text.width - maxRightBox,
    );
    const rightBoxWidth = text.width - leftBoxWidth;

    const leftShape: ExclusionRect[] = leftImages.map((image) => ({
      top: image.top,
      bottom: image.bottom,
      left: image.left,
      right: image.right,
    }));
    const rightShape: ExclusionRect[] = rightImages.map((image) => {
      const offset = rightBoxWidth - image.boxWidth;
      return {
        top: image.top,
        bottom: image.bottom,
        left: offset,
        right: rightBoxWidth - image.rightInset,
      };
    });

    leftShape.push(...breakIntervals.map((interval) => ({
      top: interval.top,
      bottom: interval.bottom,
      left: 0,
      right: leftBoxWidth,
    })));
    rightShape.push(...breakIntervals.map((interval) => ({
      top: interval.top,
      bottom: interval.bottom,
      left: 0,
      right: rightBoxWidth,
    })));

    return [
      makeWrap("left", leftShape, leftBoxWidth, height),
      makeWrap("right", rightShape, rightBoxWidth, height),
    ].filter((wrap): wrap is PageImageTextWrap => wrap !== null);
  }

  if (maxLeftBox + maxRightBox > text.width) {
    // Rare pathological layout: very wide left/right frames occur at disjoint
    // Y ranges, so their fixed float boxes cannot sit beside one another.
    return fullWidthBreak(
      [...leftImages, ...rightImages],
      text.width,
      height,
    );
  }

  const leftWrap = makeWrap(
    "left",
    leftImages.map(({ top, bottom, left, right }) => ({ top, bottom, left, right })),
    maxLeftBox,
    height,
  );
  const rightWrap = makeWrap(
    "right",
    rightImages.map((image) => ({
      top: image.top,
      bottom: image.bottom,
      left: maxRightBox - image.boxWidth,
      right: maxRightBox - image.rightInset,
    })),
    maxRightBox,
    height,
  );

  return [leftWrap, rightWrap].filter((wrap): wrap is PageImageTextWrap => wrap !== null);
}

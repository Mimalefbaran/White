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
  /** One concave polygon combines every image exclusion on this side. */
  shapeOutside: string;
}

interface ExclusionInterval {
  top: number;
  bottom: number;
  width: number;
}

interface WidthSegment extends ExclusionInterval {}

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
 * Sweeps interval boundaries and keeps the widest active exclusion on each
 * vertical slice. This merges overlapping images without widening the clear
 * gaps between vertically separated images.
 */
function mergeWidthIntervals(intervals: readonly ExclusionInterval[]): WidthSegment[] {
  if (intervals.length === 0) return [];

  const boundaries = [...new Set(intervals.flatMap((interval) => [
    interval.top,
    interval.bottom,
  ]))].sort((a, b) => a - b);
  const segments: WidthSegment[] = [];

  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const top = boundaries[index] as number;
    const bottom = boundaries[index + 1] as number;
    if (bottom <= top) continue;

    const width = intervals.reduce((maximum, interval) =>
      interval.top < bottom && interval.bottom > top
        ? Math.max(maximum, interval.width)
        : maximum,
    0);
    if (width <= 0) continue;

    const previous = segments[segments.length - 1];
    if (previous && previous.bottom === top && previous.width === width) {
      previous.bottom = bottom;
    } else {
      segments.push({ top, bottom, width });
    }
  }

  return segments;
}

/**
 * Builds one concave polygon whose lobes are attached to a float's inner edge.
 * Empty vertical gaps travel along that edge with zero area, so separate image
 * intervals do not turn into one tall rectangular exclusion.
 */
function exclusionPolygon(
  segments: readonly WidthSegment[],
  side: "left" | "right",
  boxWidth: number,
): string {
  const first = segments[0];
  if (!first) return "polygon(0px 0px, 0px 0px, 0px 0px)";

  const anchor = side === "left" ? 0 : boxWidth;
  const points = [`${anchor}px ${first.top}px`];

  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index] as WidthSegment;
    const inner = side === "left" ? segment.width : boxWidth - segment.width;

    points.push(
      `${inner}px ${segment.top}px`,
      `${inner}px ${segment.bottom}px`,
      `${anchor}px ${segment.bottom}px`,
    );

    const next = segments[index + 1];
    if (next && segment.bottom < next.top) {
      points.push(`${anchor}px ${next.top}px`);
    }
  }

  points.push(`${anchor}px ${first.top}px`);
  return `polygon(${points.join(", ")})`;
}

function makeWrap(
  side: "left" | "right",
  intervals: readonly ExclusionInterval[],
  boxWidth: number,
  height: number,
): PageImageTextWrap | null {
  const segments = mergeWidthIntervals(intervals);
  if (segments.length === 0 || boxWidth <= 0) return null;

  return {
    id: `page-image-text-wrap:${side}`,
    side,
    width: boxWidth,
    height,
    shapeOutside: exclusionPolygon(segments, side, boxWidth),
  };
}

function fullWidthBreak(
  intervals: readonly ExclusionInterval[],
  textWidth: number,
  height: number,
): PageImageTextWrap[] {
  const relevant = intervals.filter((interval) => interval.bottom > interval.top);
  if (relevant.length === 0) return [];

  const top = Math.min(...relevant.map((interval) => interval.top));
  return [{
    id: "page-image-text-wrap:break",
    side: "left",
    width: textWidth,
    height,
    shapeOutside: exclusionPolygon(
      [{ top, bottom: height, width: textWidth }],
      "left",
      textWidth,
    ),
  }];
}

/**
 * Converts page-relative image frames into at most one CSS float per side,
 * positioned inside the actual ProseMirror root.
 *
 * The old implementation inserted one float widget for every image. Browsers
 * laid those widgets out as independent floats at the same text position:
 * floats on the same side displaced one another, while a later centred image
 * could be laid over text already flowing around an earlier float.
 *
 * This implementation sweeps all image rectangles into two combined,
 * side-anchored polygons. Their transparent gaps remain available to text,
 * and a centre/full-width image fills both polygons over only its own Y range.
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
  const leftIntervals: ExclusionInterval[] = [];
  const rightIntervals: ExclusionInterval[] = [];
  const breakIntervals: ExclusionInterval[] = [];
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
      breakIntervals.push({ top, bottom, width: text.width });
      continue;
    }

    const side = (overlapLeft + overlapRight) / 2 <= textCenter ? "left" : "right";

    if (side === "left") {
      // The left float is anchored to the text column. Its polygon width ends
      // at the image edge plus a gap, leaving the rest of the line available.
      const width = Math.min(text.width, overlapRight - text.left + gap);
      leftIntervals.push({ top, bottom, width });
    } else {
      const width = Math.min(text.width, textRight - overlapLeft + gap);
      rightIntervals.push({ top, bottom, width });
    }
  }

  if (height <= 0) return [];

  const maxLeft = Math.max(0, ...leftIntervals.map((interval) => interval.width));
  const maxRight = Math.max(0, ...rightIntervals.map((interval) => interval.width));

  // When both sides leave less than a readable lane at the same Y, turn just
  // that overlap into a full-width break instead of letting text be squeezed
  // beneath or across an image.
  const sideBoundaries = [...new Set([
    ...leftIntervals.flatMap((interval) => [interval.top, interval.bottom]),
    ...rightIntervals.flatMap((interval) => [interval.top, interval.bottom]),
  ])].sort((a, b) => a - b);

  for (let index = 0; index < sideBoundaries.length - 1; index += 1) {
    const top = sideBoundaries[index] as number;
    const bottom = sideBoundaries[index + 1] as number;
    if (bottom <= top) continue;

    const leftWidth = leftIntervals.reduce((maximum, interval) =>
      interval.top < bottom && interval.bottom > top
        ? Math.max(maximum, interval.width)
        : maximum,
    0);
    const rightWidth = rightIntervals.reduce((maximum, interval) =>
      interval.top < bottom && interval.bottom > top
        ? Math.max(maximum, interval.width)
        : maximum,
    0);

    if (text.width - leftWidth - rightWidth < MIN_TEXT_WRAP_LANE_WIDTH) {
      breakIntervals.push({ top, bottom, width: text.width });
    }
  }

  if (breakIntervals.length > 0) {
    // Two floats meet at the column centre. Each covers its own half (or more
    // when required by a side image), so their combined polygons make a true
    // full-width break without two full-width floats displacing one another.
    if (maxLeft + maxRight > text.width) {
      return fullWidthBreak(
        [
          ...leftIntervals,
          ...rightIntervals,
          ...breakIntervals,
        ],
        text.width,
        height,
      );
    }

    const leftBoxWidth = Math.min(
      Math.max(text.width / 2, maxLeft),
      text.width - maxRight,
    );
    const rightBoxWidth = text.width - leftBoxWidth;
    const leftShape = [
      ...leftIntervals,
      ...breakIntervals.map((interval) => ({ ...interval, width: leftBoxWidth })),
    ];
    const rightShape = [
      ...rightIntervals,
      ...breakIntervals.map((interval) => ({ ...interval, width: rightBoxWidth })),
    ];

    return [
      makeWrap("left", leftShape, leftBoxWidth, height),
      makeWrap("right", rightShape, rightBoxWidth, height),
    ].filter((wrap): wrap is PageImageTextWrap => wrap !== null);
  }

  if (maxLeft + maxRight > text.width) {
    // Rare pathological layout: two very wide images occur at disjoint Y
    // ranges, so their fixed float boxes cannot sit beside one another.
    return fullWidthBreak(
      [...leftIntervals, ...rightIntervals],
      text.width,
      height,
    );
  }

  return [
    makeWrap("left", leftIntervals, maxLeft, height),
    makeWrap("right", rightIntervals, maxRight, height),
  ].filter((wrap): wrap is PageImageTextWrap => wrap !== null);
}

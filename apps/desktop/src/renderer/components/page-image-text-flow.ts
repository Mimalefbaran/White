import type { NotePageImage } from "@kos/domain";
import { MIN_READABLE_LANE, PAGE_IMAGE_GAP, type ImageGap } from "./page-image-spacing";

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
  /** Vertical offset from the ProseMirror root to the first image interval. */
  top: number;
  /** Document position at which the float starts; resolved by NoteEditor. */
  position?: number;
  /** Additional local offset from the anchored line to the image interval. */
  marginTop?: number;
  /** Width of the float box; shapeOutside describes its active vertical regions. */
  width: number;
  /** Height from the first through the last image interval on this side. */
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

export const PAGE_IMAGE_CAPTION_GAP = 8;
const PAGE_IMAGE_CAPTION_LINE_HEIGHT = 19;
const PAGE_IMAGE_CAPTION_AVERAGE_CHARACTER_WIDTH = 7;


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
  width: number,
  side: "left" | "right",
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
    // preserving the full clear vertical gaps between separate image bands.
    const band = {
      top,
      bottom,
      left: Math.min(...active.map((rect) => rect.left)),
      right: Math.min(width, Math.max(...active.map((rect) => rect.right))),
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
  for (const band of bands) {
    points.push(
      { x: band.left, y: band.top },
      { x: band.right, y: band.top },
      { x: band.right, y: band.bottom },
      { x: band.left, y: band.bottom },
    );
    // This forward edge joins the next interval. The reverse edge below
    // retraces it, so the bridge has zero area and cannot fill the clear gap.
    const next = bands[bands.indexOf(band) + 1];
    if (next) points.push({ x: side === "right" ? width : 0, y: next.top });
  }

  for (let index = bands.length - 1; index >= 0; index -= 1) {
    const band = bands[index] as typeof bands[number];
    points.push({ x: band.left, y: band.top });
    if (index > 0) {
      const previous = bands[index - 1] as typeof bands[number];
      points.push({ x: side === "right" ? width : 0, y: previous.bottom });
    }
  }

  // The final vertex closes onto the first one; omit that duplicate.
  const compact = points.filter((point, index) => {
    const previous = points[index - 1];
    return !previous || previous.x !== point.x || previous.y !== point.y;
  });
  const first = compact[0];
  const last = compact[compact.length - 1];
  if (first && last && first.x === last.x && first.y === last.y) compact.pop();
  const vertices = compact.map(({ x, y }) => `${x}px ${y}px`);
  return vertices.length >= 3 ? `polygon(evenodd, ${vertices.join(", ")})` : "none";
}

function makeWrap(
  side: "left" | "right",
  rectangles: readonly ExclusionRect[],
  width: number,
): PageImageTextWrap | null {
  const valid = rectangles.filter((rect) =>
    rect.right > rect.left && rect.bottom > rect.top,
  );
  if (valid.length === 0 || width <= 0) return null;

  // Floats are decoration widgets at the start of the ProseMirror root. Move
  // each float to its first occupied interval and express its polygon locally.
  // Otherwise an image below a table can alter that table's layout above it.
  const top = Math.min(...valid.map((rect) => rect.top));
  const bottom = Math.max(...valid.map((rect) => rect.bottom));
  const localRectangles = valid.map((rect) => ({
    ...rect,
    top: rect.top - top,
    bottom: rect.bottom - top,
  }));
  const shapeOutside = exclusionPolygon(localRectangles, width, side);
  if (shapeOutside === "none") return null;

  return {
    id: `page-image-text-wrap:${side}`,
    side,
    top,
    width,
    height: bottom - top,
    shapeOutside,
  };
}

function fullWidthBreak(
  intervals: readonly ExclusionRect[],
  textWidth: number,
): PageImageTextWrap[] {
  const rectangles = intervals
    .filter((interval) => interval.bottom > interval.top)
    .map((interval) => ({
      top: interval.top,
      bottom: interval.bottom,
      left: 0,
      right: textWidth,
    }));
  const wrap = makeWrap("left", rectangles, textWidth);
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
  spacing: number | ImageGap = PAGE_IMAGE_GAP,
): PageImageTextWrap[] {
  const { inline: gap, block } = typeof spacing === "number"
    ? { inline: spacing, block: spacing }
    : spacing;
  if (text.width <= 0 || gap < 0) return [];

  const textRight = text.left + text.width;
  const textCenter = text.left + text.width / 2;
  const leftImages: SideImageRect[] = [];
  const rightImages: SideImageRect[] = [];
  const breakIntervals: ExclusionRect[] = [];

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

    // Ignore frames whose clearance never reaches the column. An image that
    // merely touches the column edge still needs its gap.
    if (
      imageRight + gap <= text.left || imageLeft - gap >= textRight ||
      imageBottom + block <= text.top
    ) continue;

    const top = Math.max(0, imageTop - text.top - block);
    const bottom = Math.max(0, imageBottom - text.top + block);
    if (bottom <= top) continue;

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

  if (leftImages.length === 0 && rightImages.length === 0 && breakIntervals.length === 0) return [];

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

    // A float blocks everything from its column edge to the image's far side,
    // including any empty strip before the image.
    const leftWidth = leftImages.reduce((maximum, image) =>
      image.top < bottom && image.bottom > top
        ? Math.max(maximum, image.right)
        : maximum,
    0);
    const rightWidth = rightImages.reduce((maximum, image) =>
      image.top < bottom && image.bottom > top
        ? Math.max(maximum, image.boxWidth)
        : maximum,
    0);

    if (text.width - leftWidth - rightWidth < MIN_READABLE_LANE) {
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
      makeWrap("left", leftShape, leftBoxWidth),
      makeWrap("right", rightShape, rightBoxWidth),
    ].filter((wrap): wrap is PageImageTextWrap => wrap !== null);
  }

  if (maxLeftBox + maxRightBox > text.width) {
    // Rare pathological layout: very wide left/right frames occur at disjoint
    // Y ranges, so their fixed float boxes cannot sit beside one another.
    return fullWidthBreak(
      [...leftImages, ...rightImages],
      text.width,
    );
  }

  const leftWrap = makeWrap(
    "left",
    leftImages.map(({ top, bottom, left, right }) => ({ top, bottom, left, right })),
    maxLeftBox,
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
  );

  return [leftWrap, rightWrap].filter((wrap): wrap is PageImageTextWrap => wrap !== null);
}

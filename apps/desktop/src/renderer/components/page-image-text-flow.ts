import type { NotePageImage } from "@kos/domain";

export interface PageFlowRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PageImageTextWrap {
  id: string;
  side: "left" | "right";
  width: number;
  /** Height from the first ProseMirror line through the image, caption and bottom gap. */
  height: number;
  /** A polygon limits the float exclusion to the image's true vertical interval. */
  shapeOutside: string;
}

const DEFAULT_TEXT_GAP = 22;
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

function exclusionPolygon(
  left: number,
  top: number,
  right: number,
  bottom: number,
): string {
  return `polygon(${left}px ${top}px, ${right}px ${top}px, ${right}px ${bottom}px, ${left}px ${bottom}px)`;
}

const MIN_TEXT_WRAP_LANE_WIDTH = 360;

function fullWidthTextBreak(
  id: string,
  textWidth: number,
  top: number,
  bottom: number,
): PageImageTextWrap {
  return {
    id,
    side: "left",
    width: textWidth,
    height: bottom,
    shapeOutside: exclusionPolygon(0, top, textWidth, bottom),
  };
}

/**
 * Converts page-relative image frames into CSS float exclusions positioned
 * inside the actual ProseMirror root.
 *
 * All float widgets start at the first text position. Their polygon—not a
 * positive margin-top—determines the vertical interval where they exclude
 * text. This is important when a later image must not shorten earlier lines.
 */
export function calculatePageImageTextWraps(
  images: readonly NotePageImage[],
  page: PageFlowRect,
  text: PageFlowRect,
  gap = DEFAULT_TEXT_GAP,
): PageImageTextWrap[] {
  const textRight = text.left + text.width;
  const textCenter = text.left + text.width / 2;

  if (text.width <= 0 || gap < 0) return [];

  return images
    .map((image): PageImageTextWrap | null => {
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
      if (overlapWidth <= 0 || imageBottom <= text.top) return null;

      // Images whose visual centre is near the reading column's centre
      // use a full-width break. A small tolerance absorbs pointer jitter,
      // without treating a left/right image that merely touches the centre
      // with its edge as a centred image.
      const centerTolerance = Math.max(gap * 2, text.width * 0.08);
      const imageCenter = (imageLeft + imageRight) / 2;
      const isCentered =
        imageLeft < textCenter &&
        imageRight > textCenter &&
        Math.abs(imageCenter - textCenter) <= centerTolerance;

      const side = (overlapLeft + overlapRight) / 2 <= textCenter ? "left" : "right";

      // The polygon starts one optical gap before the frame and ends one gap
      // after it. Its transparent upper region preserves earlier paragraph lines.
      const top = Math.max(0, imageTop - text.top - gap);
      const bottom = Math.max(0, imageBottom - text.top + gap);
      const height = bottom;

      // Near-full-width and centre-crossing images become editorial breaks,
      // with text resuming below them instead of switching float sides.
      if (overlapWidth >= text.width - gap * 2 || isCentered) {
        return fullWidthTextBreak(image.id, text.width, top, bottom);
      }

      if (side === "left") {
        // Anchor the float at the text column's left edge. Leave any area
        // between the column edge and the image available to the text.
        const width = Math.min(text.width, overlapRight - text.left + gap);
        if (text.width - width < MIN_TEXT_WRAP_LANE_WIDTH) {
          return fullWidthTextBreak(image.id, text.width, top, bottom);
        }
        const shapeLeft = Math.max(0, overlapLeft - text.left - gap);
        return {
          id: image.id,
          side,
          width,
          height,
          shapeOutside: exclusionPolygon(shapeLeft, top, width, bottom),
        };
      }

      // Anchor at the right edge and preserve the strip beyond the image.
      const width = Math.min(text.width, textRight - overlapLeft + gap);
      if (text.width - width < MIN_TEXT_WRAP_LANE_WIDTH) {
        return fullWidthTextBreak(image.id, text.width, top, bottom);
      }
      const rightInset = Math.max(0, textRight - overlapRight - gap);
      const shapeRight = Math.max(0, width - rightInset);
      return {
        id: image.id,
        side,
        width,
        height,
        shapeOutside: exclusionPolygon(0, top, shapeRight, bottom),
      };
    })
    .filter((wrap): wrap is PageImageTextWrap => wrap !== null);
}

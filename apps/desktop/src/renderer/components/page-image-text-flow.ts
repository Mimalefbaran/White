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
  height: number;
  marginTop: number;
  shapeOutside: string;
}

const DEFAULT_TEXT_GAP = 18;

/**
 * Converts page-relative image frames into invisible float exclusions for the
 * note's editable text column. The inset shape reserves only the image area,
 * so text can use the free space on either side of an image like a magazine.
 *
 * Images below the currently rendered text are intentionally retained: as the
 * user writes more, the text will flow around them when it reaches that point.
 */
export function calculatePageImageTextWraps(
  images: readonly NotePageImage[],
  page: PageFlowRect,
  text: PageFlowRect,
  gap = DEFAULT_TEXT_GAP,
): PageImageTextWrap[] {
  const textRight = text.left + text.width;
  const textBottom = text.top + text.height;
  const textCenter = text.left + text.width / 2;

  if (text.width <= 0 || gap < 0) return [];

  return images
    .map((image): PageImageTextWrap | null => {
      const imageLeft = page.left + image.x;
      const imageRight = imageLeft + image.width;
      const imageTop = page.top + image.y;
      const imageBottom = imageTop + image.height;

      const overlapLeft = Math.max(text.left, imageLeft);
      const overlapRight = Math.min(textRight, imageRight);
      const overlapWidth = overlapRight - overlapLeft;

      // No horizontal intersection, or the whole frame ends before the text.
      if (overlapWidth <= 0 || imageBottom <= text.top) return null;

      const side = (overlapLeft + overlapRight) / 2 <= textCenter ? "left" : "right";
      const topMargin = imageTop - text.top - gap;
      const floatHeight = image.height + gap * 2;

      // A nearly full-width image should behave like an editorial full-bleed
      // break instead of squeezing the remaining text into an unreadable sliver.
      if (overlapWidth >= text.width - gap * 2) {
        return {
          id: image.id,
          side: "left",
          width: text.width,
          height: floatHeight,
          marginTop: topMargin,
          shapeOutside: "inset(" + gap + "px 0px " + gap + "px 0px)",
        };
      }

      if (side === "left") {
        const leftInset = overlapLeft - text.left;
        const width = Math.min(text.width, imageRight - text.left + gap);
        const rightInset = Math.max(0, width - leftInset - overlapWidth);
        return {
          id: image.id,
          side,
          width,
          height: floatHeight,
          marginTop: topMargin,
          shapeOutside: "inset(" + gap + "px " + rightInset + "px " + gap + "px " + leftInset + "px)",
        };
      }

      const width = Math.min(text.width, textRight - imageLeft + gap);
      const leftInset = Math.max(0, width - (textRight - overlapLeft));
      const rightInset = textRight - overlapRight;
      return {
        id: image.id,
        side,
        width,
        height: floatHeight,
        marginTop: topMargin,
        shapeOutside: "inset(" + gap + "px " + rightInset + "px " + gap + "px " + leftInset + "px)",
      };
    })
    .filter((wrap): wrap is PageImageTextWrap => wrap !== null)
    .sort((a, b) => a.marginTop - b.marginTop);
}

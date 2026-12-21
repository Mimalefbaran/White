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
 * Converts page-relative image frames into CSS float exclusions positioned
 * inside the actual ProseMirror root. The float's shape includes the optical
 * gap, rather than trimming that gap away with shape-outside insets.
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
      const imageBottom = imageTop + image.height;

      const overlapLeft = Math.max(text.left, imageLeft);
      const overlapRight = Math.min(textRight, imageRight);
      const overlapWidth = overlapRight - overlapLeft;

      if (overlapWidth <= 0 || imageBottom <= text.top) return null;

      const side = (overlapLeft + overlapRight) / 2 <= textCenter ? "left" : "right";
      const marginTop = imageTop - text.top - gap;
      const height = image.height + gap * 2;

      // Treat near-full-width images as full-bleed editorial breaks.
      if (overlapWidth >= text.width - gap * 2) {
        return {
          id: image.id,
          side: "left",
          width: text.width,
          height,
          marginTop,
          shapeOutside: "inset(0px)",
        };
      }

      if (side === "left") {
        // The float is anchored to the text column's left edge. Its shape
        // starts gap pixels before the image and ends gap pixels after it.
        const width = Math.min(text.width, overlapRight - text.left + gap);
        const leftInset = Math.max(0, overlapLeft - text.left - gap);
        return {
          id: image.id,
          side,
          width,
          height,
          marginTop,
          shapeOutside: "inset(0px 0px 0px " + leftInset + "px)",
        };
      }

      // Mirror the same geometry for a right-aligned image.
      const width = Math.min(text.width, textRight - overlapLeft + gap);
      const rightInset = Math.max(0, textRight - overlapRight - gap);
      return {
        id: image.id,
        side,
        width,
        height,
        marginTop,
        shapeOutside: "inset(0px " + rightInset + "px 0px 0px)",
      };
    })
    .filter((wrap): wrap is PageImageTextWrap => wrap !== null)
    .sort((a, b) => a.marginTop - b.marginTop);
}

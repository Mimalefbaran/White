/**
 * The single spacing rule for page images. Images never move the reading column:
 * text, title and banners all keep this clearance, then flow back normally.
 */
export const PAGE_IMAGE_SPACE = 32;

export interface ImageGap {
  inline: number;
  block: number;
}

export const PAGE_IMAGE_GAP: ImageGap = {
  inline: PAGE_IMAGE_SPACE,
  // Half vertically: line leading and the fixed line grid add the rest, and a
  // larger value leaves lines indented well below the image.
  block: PAGE_IMAGE_SPACE / 2,
};

/** About 45 Latin characters at 16px: narrower lanes send text below an image. */
export const MIN_READABLE_LANE = 360;

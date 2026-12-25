import { MAX_NOTE_PAGE_IMAGE_CAPTION_LENGTH } from "@kos/domain";

const FIGURE_CAPTION_LINE = /^(?:fig(?:ure)?\\.?|image|plate|photo|picture|abbildung|abb\\.?|bild|شکل|تصویر|تصوير|عکس)\\s*(?:no\\.?\\s*)?#?[\\d۰-۹٠-٩]+(?:[.-][\\d۰-۹٠-٩]+)*(?:\\s*[:.)\\-–—]\\s*|\\s+)(.*)$/iu;
const FIGURE_LABEL_ONLY = /^(?:fig(?:ure)?\\.?|image|plate|photo|picture|abbildung|abb\\.?|bild|شکل|تصویر|تصوير|عکس)\\s*(?:no\\.?\\s*)?#?[\\d۰-۹٠-٩]+(?:[.-][\\d۰-۹٠-٩]+)*[.:)]?$/iu;

/** Extract labelled figure captions from PDF text while leaving ordinary prose alone. */
export function extractPdfFigureCaptions(pageText: string): string[] {
  const lines = pageText
    .replace(/\\u0000/g, "")
    .split(/\\r?\\n/)
    .map((line) => line.replace(/\\s+/gu, " ").trim())
    .filter(Boolean);
  const captions: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const match = FIGURE_CAPTION_LINE.exec(line);
    if (match) {
      let caption = (match[1] ?? "").trim();
      if (!caption) {
        const following = lines[index + 1] ?? "";
        if (following && !FIGURE_LABEL_ONLY.test(following)) {
          caption = following;
          index += 1;
        }
      }
      if (caption) captions.push(caption);
      continue;
    }

    if (FIGURE_LABEL_ONLY.test(line)) {
      const following = lines[index + 1] ?? "";
      if (following && !FIGURE_LABEL_ONLY.test(following)) {
        captions.push(following);
        index += 1;
      }
    }
  }

  return Array.from(new Set(captions))
    .map((value) => value.trim())
    .filter(Boolean);
}

/** Store all labelled captions for a page in the existing single caption field. */
export function getPdfPageCaption(pageText: string): string | undefined {
  const caption = extractPdfFigureCaptions(pageText)
    .join(" · ")
    .slice(0, MAX_NOTE_PAGE_IMAGE_CAPTION_LENGTH)
    .trim();
  return caption || undefined;
}

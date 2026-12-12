/**
 * Read the page count from the visible PDF page tree when it is not compressed.
 * Chromium's built-in PDF renderer remains responsible for rendering the file.
 * Some PDFs store their page tree in object streams; those return null rather
 * than reporting a guessed page count.
 */
export function readPdfPageCount(buffer: ArrayBuffer): number | null {
  const source = new TextDecoder("latin1").decode(buffer);
  const treeCounts = Array.from(
    source.matchAll(/\/Type\s*\/Pages\b([\s\S]*?)endobj/g),
    (match) => {
      const count = match[1]?.match(/\/Count\s+(\d+)\b/);
      return count ? Number(count[1]) : 0;
    },
  ).filter((count) => Number.isSafeInteger(count) && count > 0);

  if (treeCounts.length > 0) return Math.max(...treeCounts);

  const leafPages = source.match(/\/Type\s*\/Page\b/g)?.length ?? 0;
  return leafPages > 0 ? leafPages : null;
}

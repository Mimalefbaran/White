export interface PdfSearchOptions {
  matchCase: boolean;
  wholeWord: boolean;
}

export interface PdfTextMatch {
  start: number;
  end: number;
  text: string;
  snippet: string;
}

export const DEFAULT_PDF_SEARCH_OPTIONS: PdfSearchOptions = {
  matchCase: false,
  wholeWord: false,
};

const WORD_CHARACTER = /^[\p{L}\p{N}_\u200c]$/u;

function previousCodePoint(value: string, offset: number): string {
  if (offset <= 0) return "";
  let start = offset - 1;
  const code = value.charCodeAt(start);
  if (code >= 0xdc00 && code <= 0xdfff && start > 0) {
    const previous = value.charCodeAt(start - 1);
    if (previous >= 0xd800 && previous <= 0xdbff) start -= 1;
  }
  return value.slice(start, offset);
}

function nextCodePoint(value: string, offset: number): string {
  if (offset >= value.length) return "";
  const code = value.codePointAt(offset);
  return code === undefined ? "" : String.fromCodePoint(code);
}

function isWholeWordMatch(value: string, start: number, end: number): boolean {
  return !WORD_CHARACTER.test(previousCodePoint(value, start))
    && !WORD_CHARACTER.test(nextCodePoint(value, end));
}

function snippetAround(value: string, start: number, end: number, context = 38): string {
  const from = Math.max(0, start - context);
  const to = Math.min(value.length, end + context);
  const prefix = from > 0 ? "…" : "";
  const suffix = to < value.length ? "…" : "";
  return `${prefix}${value.slice(from, to).replace(/\s+/gu, " ").trim()}${suffix}`;
}

/**
 * Find every occurrence in a page without changing source offsets. Whitespace
 * inside a phrase is flexible so PDF text fragments and OCR line breaks match.
 */
export function findPdfTextMatches(
  source: string,
  query: string,
  options: PdfSearchOptions = DEFAULT_PDF_SEARCH_OPTIONS,
): PdfTextMatch[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const expression = trimmed.split(/\s+/u)
    .map((part) => part.replace(/[.*+?^\${}()|[\]\\]/gu, "\\$&"))
    .join("\\s+");
  const matcher = new RegExp(expression, options.matchCase ? "gu" : "giu");
  const matches: PdfTextMatch[] = [];

  for (const match of source.matchAll(matcher)) {
    const text = match[0];
    const start = match.index;
    const end = start + text.length;
    if (options.wholeWord && !isWholeWordMatch(source, start, end)) continue;
    matches.push({ start, end, text, snippet: snippetAround(source, start, end) });
  }

  return matches;
}

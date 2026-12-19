/**
 * Hover translation picks the text under the pointer. A PDF text layer is a
 * pile of small spans (usually one per line fragment), so a sentence almost
 * never lives in a single span. These helpers rebuild the real sentence from
 * neighbouring spans: they decide how consecutive spans join (space, no space,
 * hyphenated line break, hard break) and then find the sentence boundaries.
 *
 * Everything here is pure; the DOM/geometry measuring lives in PdfReader.
 */

/** Same limit the main process enforces on a translation request. */
export const MAX_HOVER_TEXT = 800;

export type Joiner = "space" | "none" | "dehyphen" | "break";

export interface HoverSegment {
  text: string;
  /** How this segment attaches to the previous one (ignored for the first). */
  joinBefore: Joiner;
}

/** Measured relation between two consecutive spans, in CSS pixels. */
export interface SegmentLayout {
  sameLine: boolean;
  /** Horizontal distance between the spans' nearest edges (same line only). */
  gap: number;
  /** Top-to-top distance to the next span (different lines only). */
  verticalDistance: number;
  /** Line height of the earlier span. */
  height: number;
}

const CLOSING_PUNCTUATION = /^[,.;:!?)\]}%»”’،؛؟]/u;
const OPENING_PUNCTUATION = /[([{«“‘]$/u;
const TERMINATORS = new Set([".", "!", "?", "…", "؟", "。", "！", "？"]);
const CLOSERS = new Set(['"', "'", "”", "’", "»", ")", "]", "}", "”"]);
/** Words that end in a period without ending the sentence ("Dr. Smith", "Fig. 3"). */
const ABBREVIATIONS = new Set([
  "dr", "mr", "mrs", "ms", "prof", "sr", "jr", "st", "vs", "fig", "figs", "eq", "eqs",
  "no", "nos", "vol", "pp", "cf", "al", "inc", "ltd", "approx", "ca", "e.g", "i.e",
]);

/** Decide how two consecutive text-layer spans attach to each other. */
export function joinerBetween(previous: string, next: string, layout: SegmentLayout): Joiner {
  const height = Math.max(layout.height, 1);
  if (layout.sameLine) {
    if (layout.gap > height * 3) return "break"; // another column or a table cell
    const alreadySeparated = /\s$/u.test(previous) || /^\s/u.test(next);
    // A run split mid-word (font change, kerning): no gap, so no space.
    if (layout.gap < height * 0.12 && !alreadySeparated) return "none";
  } else {
    // Out of order (new column) or far below (new paragraph / figure caption).
    if (layout.verticalDistance <= 0 || layout.verticalDistance > height * 2.2) return "break";
    if (/\p{L}[-\u00ad]$/u.test(previous)) {
      // "transla-" + "tion" is one word; "Anglo-" + "Saxon" keeps its hyphen.
      if (/^\p{Ll}/u.test(next)) return "dehyphen";
      if (/^[\p{L}\p{N}]/u.test(next)) return "none";
    }
  }
  if (CLOSING_PUNCTUATION.test(next) || OPENING_PUNCTUATION.test(previous)) return "none";
  return "space";
}

function wordBefore(text: string, end: number): string {
  let start = end;
  while (start > 0 && /[\p{L}.]/u.test(text[start - 1] ?? "")) start -= 1;
  return text.slice(start, end).toLowerCase().replace(/^\.+/, "");
}

/** Is there a sentence boundary right after `text[index]` (a terminator)? Returns the boundary end, or -1. */
function boundaryAfter(text: string, index: number): number {
  const terminator = text[index] ?? "";
  if (!TERMINATORS.has(terminator)) return -1;
  let end = index + 1;
  while (end < text.length && (TERMINATORS.has(text[end] ?? "") || CLOSERS.has(text[end] ?? ""))) end += 1;
  // "3.14", "example.com": a terminator inside a token is not a boundary.
  if (end < text.length && !/\s/u.test(text[end] ?? "")) return -1;
  if (terminator === ".") {
    const word = wordBefore(text, index);
    if (ABBREVIATIONS.has(word)) return -1;
    if (/^\p{Lu}$/u.test(text.slice(index - 1, index)) && !/\p{L}/u.test(text[index - 2] ?? "")) return -1; // "J. Smith"
    const after = text.slice(end).trimStart();
    if (/^\p{Ll}/u.test(after)) return -1; // continues in lowercase: not a new sentence
  }
  return end;
}

function normalize(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

/** Cut an over-long sentence down to a window around the caret, on word boundaries. */
function windowAround(text: string, caret: number, limit: number): string {
  if (text.length <= limit) return text;
  let start = Math.max(0, caret - Math.floor(limit / 2));
  let end = Math.min(text.length, start + limit);
  start = Math.max(0, end - limit);
  if (start > 0) {
    const space = text.indexOf(" ", start);
    if (space !== -1 && space < caret) start = space + 1;
  }
  if (end < text.length) {
    const space = text.lastIndexOf(" ", end);
    if (space > caret) end = space;
  }
  return text.slice(start, end);
}

/**
 * The sentence that contains `offset` within `segments[segmentIndex]`, joined
 * across neighbouring segments and never longer than MAX_HOVER_TEXT.
 */
export function sentenceAt(segments: readonly HoverSegment[], segmentIndex: number, offset: number): string {
  const target = segments[segmentIndex];
  if (!target) return "";

  let full = "";
  const starts: number[] = [];
  const ends: number[] = [];
  const hardBreaks = new Set<number>();
  segments.forEach((segment, index) => {
    if (index > 0 && full) {
      switch (segment.joinBefore) {
        case "dehyphen":
          full = full.replace(/[-\u00ad]$/u, "");
          ends[index - 1] = (ends[index - 1] ?? full.length + 1) - 1;
          break;
        case "none":
          break;
        case "break":
          hardBreaks.add(full.length + 1);
          full += " ";
          break;
        case "space":
          if (!/\s$/u.test(full) && !/^\s/u.test(segment.text)) full += " ";
          break;
      }
    }
    starts[index] = full.length;
    full += segment.text;
    ends[index] = full.length;
  });

  const caret = Math.min(
    (starts[segmentIndex] ?? 0) + Math.max(0, offset),
    ends[segmentIndex] ?? full.length,
  );

  // Walk the text once, collecting [start, end) ranges split at boundaries and hard breaks.
  const ranges: Array<[number, number]> = [];
  let rangeStart = 0;
  for (let index = 0; index < full.length; index += 1) {
    if (hardBreaks.has(index) && index > rangeStart) {
      ranges.push([rangeStart, index]);
      rangeStart = index;
    }
    const boundary = boundaryAfter(full, index);
    if (boundary !== -1) {
      // The whitespace after a sentence belongs to that sentence.
      let to = boundary;
      while (to < full.length && /\s/u.test(full[to] ?? "")) to += 1;
      ranges.push([rangeStart, to]);
      rangeStart = to;
      index = to - 1;
    }
  }
  if (rangeStart < full.length) ranges.push([rangeStart, full.length]);

  // A caret past the last range (trailing whitespace) falls back to the last sentence.
  const range = ranges.find(([from, to]) => caret >= from && caret < to)
    ?? [...ranges].reverse().find(([from]) => caret >= from)
    ?? ranges[0];
  if (!range) return "";
  const raw = full.slice(range[0], range[1]);
  const leading = raw.length - raw.trimStart().length;
  return normalize(windowAround(raw.trim(), Math.max(0, caret - range[0] - leading), MAX_HOVER_TEXT));
}

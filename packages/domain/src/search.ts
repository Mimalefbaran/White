import type { NoteBody, PMNode } from "./note.js";

export const MAX_SEARCH_QUERY_LENGTH = 200;
export const MAX_RECENT_SEARCHES = 10;

const PERSIAN_STOP_WORDS = new Set([
  "از", "به", "در", "را", "با", "و", "یا", "تا", "که", "این", "آن", "یک", "هم",
  "من", "تو", "ما", "شما", "است", "هست", "بود", "باشد", "هستند", "شد", "شود",
  "کرد", "کردن", "می", "های", "ها", "برای", "روی", "پس", "اما", "اگر", "چون",
  "همه", "باید", "خود", "دیگر", "آنها", "ایشان", "هر", "چه", "چرا", "چگونه",
]);
const ENGLISH_STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "being", "but", "by",
  "can", "could", "did", "do", "does", "for", "from", "had", "has", "have",
  "he", "her", "here", "hers", "him", "his", "how", "i", "if", "in", "into",
  "is", "it", "its", "may", "me", "might", "more", "most", "my", "no", "not",
  "of", "on", "or", "our", "ours", "she", "should", "so", "some", "than",
  "that", "the", "their", "them", "then", "there", "these", "they", "this",
  "those", "to", "too", "us", "was", "we", "were", "what", "when", "where",
  "which", "who", "why", "will", "with", "would", "you", "your",
]);

/** Normalizes one grapheme-like segment for search and match highlighting. */
export function normalizeSearchTextSegment(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\u200C-\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .toLocaleLowerCase("fa");
}

/** Search-only normalization; canonical note content and its hash are untouched. */
export function normalizeSearchText(value: string): string {
  return normalizeSearchTextSegment(value).replace(/\s+/g, " ").trim();
}

/** Unicode-aware tokens shared by keyword extraction and safe FTS query building. */
export function tokenizeSearchText(value: string): string[] {
  const normalized = normalizeSearchText(value);
  const matches = normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const token of matches) {
    if (Array.from(token).length < 2 || seen.has(token)) continue;
    seen.add(token);
    result.push(token);
  }
  return result;
}

/** Produces a conservative FTS5 AND-prefix query with safely quoted tokens. */
export function buildFtsMatchQuery(value: string): string {
  if (value.length > MAX_SEARCH_QUERY_LENGTH) return "";
  return tokenizeSearchText(value)
    .map((token) => '"' + token.replace(/"/g, '""') + '"*')
    .join(" AND ");
}

/** Extracts plain searchable text from structured editor nodes without mutating them. */
export function extractPlainText(doc: PMNode): string {
  const parts: string[] = [];
  const visit = (node: PMNode): void => {
    if (typeof node.text === "string" && node.text.length > 0) parts.push(node.text);
    if (node.type === "mathExpression" && node.attrs) {
      for (const key of ["latex", "tex", "formula"]) {
        const value = node.attrs[key];
        if (typeof value === "string" && value.length > 0) parts.push(value);
      }
    }
    if (node.content) for (const child of node.content) visit(child);
  };
  visit(doc);
  return parts.join(" ");
}

/** Includes visible image descriptions, but never image bytes or blob references. */
export function extractNoteSearchContent(body: NoteBody): string {
  const parts = [extractPlainText(body.doc)];
  for (const image of body.images ?? []) {
    if (image.alt) parts.push(image.alt);
    if (image.caption) parts.push(image.caption);
  }
  if (body.banner?.alt) parts.push(body.banner.alt);
  return parts.filter(Boolean).join(" ");
}

/** Lightweight per-note keyword candidates; title occurrences carry extra weight. */
export function extractSearchKeywords(title: string, body: string, limit = 16): string[] {
  const scores = new Map<string, number>();
  const add = (value: string, weight: number) => {
    for (const token of tokenizeSearchText(value)) {
      if (PERSIAN_STOP_WORDS.has(token) || ENGLISH_STOP_WORDS.has(token)) continue;
      scores.set(token, (scores.get(token) ?? 0) + weight);
    }
  };
  add(title, 3);
  add(body, 1);
  const safeLimit = Number.isInteger(limit) ? Math.max(0, Math.min(limit, 32)) : 16;
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length || a[0].localeCompare(b[0]))
    .slice(0, safeLimit)
    .map(([token]) => token);
}

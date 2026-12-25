import { compareHlc, type PMNode } from "@kos/domain";
import type { CaptureService } from "./capture-service.js";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const MAX_QUERY_LENGTH = 200;
const MAX_QUERY_TERMS = 12;
const EXCERPT_LENGTH = 140;
const EXCERPT_CONTEXT = 18;

export interface NoteSearchResult {
  id: string;
  title: string;
  excerpt: string;
  matchCount: number;
  updatedHlc: string;
}

/**
 * Searches the current, locally stored note versions. This intentionally uses
 * CaptureService rather than reaching into the database: the search service
 * sees the same live notes as the rest of the application.
 *
 * The first implementation scans current note bodies in memory. A persistent
 * FTS index can be introduced later behind this API without changing the UI.
 */
export class SearchService {
  constructor(private readonly capture: Pick<CaptureService, "listNoteIds" | "getNote">) {}

  searchNotes(query: string, requestedLimit = DEFAULT_LIMIT): NoteSearchResult[] {
    if (typeof query !== "string" || query.length > MAX_QUERY_LENGTH) {
      throw new Error("Invalid search query");
    }

    const normalizedQuery = normalize(query.trim());
    const terms = [...new Set(normalizedQuery.split(/\s+/).filter(Boolean))];
    if (terms.length === 0) return [];
    if (terms.length > MAX_QUERY_TERMS) {
      throw new Error("Too many search terms");
    }
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(MAX_LIMIT, Math.max(1, Math.trunc(requestedLimit)))
      : DEFAULT_LIMIT;

    const matches: Array<NoteSearchResult & { score: number }> = [];

    for (const id of this.capture.listNoteIds()) {
      const note = this.capture.getNote(id);
      if (!note) continue;

      const body = extractPlainText(note.doc).normalize("NFKC");
      const normalizedTitle = normalize(note.title);
      const normalizedBody = normalize(body);
      let score = 0;
      let matchesEveryTerm = true;

      for (const term of terms) {
        const titleCount = countOccurrences(normalizedTitle, term);
        const bodyCount = countOccurrences(normalizedBody, term);
        if (titleCount === 0 && bodyCount === 0) {
          matchesEveryTerm = false;
          break;
        }
        score += titleCount * 12 + bodyCount;
        if (normalizedTitle.startsWith(term)) score += 3;
      }

      if (!matchesEveryTerm) continue;

      matches.push({
        id: note.id,
        title: note.title,
        excerpt: createExcerpt(body, terms, normalizedQuery),
        matchCount: countSearchMatches(normalizedTitle, normalizedQuery) +
          countSearchMatches(normalizedBody, normalizedQuery),
        updatedHlc: note.updatedHlc,
        score,
      });
    }

    matches.sort((a, b) => b.score - a.score || compareHlc(b.updatedHlc, a.updatedHlc));
    return matches.slice(0, limit).map(({ score: _score, ...result }) => result);
  }
}

/**
 * Canonicalizes Persian/Arabic text before matching. NFKD exposes optional
 * vowel/hamza marks so they can be ignored; formatting controls (including
 * ZWNJ) and punctuation become word boundaries rather than breaking matches.
 */
function normalizeSegment(value: string): string {
  return value.normalize("NFKC")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/\u200c/gu, "")
    .replace(/\p{Cf}/gu, " ")
    .replace(/[\u0640]/g, "")
    .replace(/ٱ/g, "ا")
    .replace(/[ك]/g, "ک")
    .replace(/[يى]/g, "ی")
    .replace(/[ةۀە]/g, "ه")
    .toLocaleLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/g, " ");
}

function normalize(value: string): string {
  return normalizeSegment(value).trim();
}

function extractPlainText(node: PMNode): string {
  if (node.type === "text") return node.text ?? "";
  const children = node.content?.map(extractPlainText).filter(Boolean) ?? [];
  if (node.type === "paragraph") return children.join("");
  return children.join(" ");
}

function countOccurrences(source: string, term: string): number {
  let count = 0;
  let from = 0;
  while (true) {
    const index = source.indexOf(term, from);
    if (index < 0) return count;
    count += 1;
    from = index + Math.max(1, term.length);
  }
}

function isWordCharacter(value: string | undefined): boolean {
  return value !== undefined && /[\\p{L}\\p{N}]/u.test(value);
}

function collectWholeWordOccurrences(
  source: string,
  query: string,
): Array<{ from: number; to: number }> {
  const matches: Array<{ from: number; to: number }> = [];
  let offset = 0;

  while (offset < source.length) {
    const from = source.indexOf(query, offset);
    if (from < 0) break;
    const to = from + query.length;
    if (!isWordCharacter(from > 0 ? source[from - 1] : undefined) &&
      !isWordCharacter(to < source.length ? source[to] : undefined)) {
      matches.push({ from, to });
    }
    offset = from + Math.max(1, query.length);
  }

  return matches;
}

/** Mirrors the renderer's phrase-first, whole-word highlight count. */
function countSearchMatches(source: string, normalizedQuery: string): number {
  if (!normalizedQuery) return 0;
  const phraseMatches = collectWholeWordOccurrences(source, normalizedQuery);
  if (phraseMatches.length > 0) return phraseMatches.length;

  const terms = [...new Set(normalizedQuery.split(/\\s+/u).filter(Boolean))];
  const matches = terms.flatMap((term) => collectWholeWordOccurrences(source, term));
  return matches
    .sort((a, b) => a.from - b.from || a.to - b.to)
    .filter((match, index, all) =>
      !all.slice(0, index).some((previous) =>
        match.from < previous.to && match.to > previous.from,
      ),
    ).length;
}

function createExcerpt(body: string, terms: readonly string[], normalizedQuery: string): string {
  if (body.length <= EXCERPT_LENGTH) return body;

  const normalized = normalizeWithOffsets(body);
  const phraseHit = normalizedQuery ? normalized.text.indexOf(normalizedQuery) : -1;
  const hits = terms.map((term) => normalized.text.indexOf(term)).filter((index) => index >= 0);
  const hit = phraseHit >= 0
    ? phraseHit
    : hits.length > 0
      ? Math.min(...hits)
      : 0;
  const sourceHit = normalized.offsets[hit] ?? 0;
  const start = Math.max(0, sourceHit - EXCERPT_CONTEXT);
  const end = Math.min(body.length, start + EXCERPT_LENGTH);
  const excerpt = body.slice(start, end).trim();
  return (start > 0 ? "…" : "") + excerpt + (end < body.length ? "…" : "");
}

/**
 * Normalizes text while retaining a mapping from each normalized UTF-16
 * code unit back to its source offset. This keeps excerpts aligned when
 * NFKC, Persian/Arabic letter folding, or diacritic removal changes length.
 */
function normalizeWithOffsets(value: string): { text: string; offsets: number[] } {
  let text = "";
  const offsets: number[] = [];

  for (const match of value.matchAll(/\P{M}\p{M}*/gu)) {
    const sourceStart = match.index ?? 0;
    const normalizedSegment = normalizeSegment(match[0]!);

    for (const character of normalizedSegment) {
      if (/\s/u.test(character)) {
        if (text.length > 0 && !text.endsWith(" ")) {
          text += " ";
          offsets.push(sourceStart);
        }
        continue;
      }

      text += character;
      for (let unit = 0; unit < character.length; unit += 1) {
        offsets.push(sourceStart);
      }
    }
  }

  if (text.endsWith(" ")) {
    text = text.slice(0, -1);
    offsets.pop();
  }

  return { text, offsets };
}

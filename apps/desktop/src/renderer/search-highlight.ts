function normalizeSearchTextSegment(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/gu, "")
    .replace(/[يى]/gu, "ی")
    .replace(/ك/gu, "ک")
    .toLocaleLowerCase();
}

function normalizeSearchText(value: string): string {
  return normalizeSearchTextSegment(value).replace(/\s+/gu, " ").trim();
}
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

export interface SearchHighlightRange {
  from: number;
  to: number;
}

interface MappedText {
  text: string;
  starts: number[];
  ends: number[];
}

function appendNormalized(mapped: MappedText, value: string, from: number, to: number): void {
  for (const character of value) {
    if (/\s/u.test(character)) {
      if (mapped.text.length > 0 && !mapped.text.endsWith(" ")) {
        mapped.text += " ";
        mapped.starts.push(from);
        mapped.ends.push(to);
      }
      continue;
    }

    mapped.text += character;
    for (let unit = 0; unit < character.length; unit += 1) {
      mapped.starts.push(from);
      mapped.ends.push(to);
    }
  }
}

function createMappedText(value: string): MappedText {
  const mapped: MappedText = { text: "", starts: [], ends: [] };
  for (const match of value.matchAll(/\P{M}\p{M}*/gu)) {
    const sourceStart = match.index ?? 0;
    appendNormalized(mapped, normalizeSearchTextSegment(match[0]!), sourceStart, sourceStart + match[0]!.length);
  }
  trimTrailingSpace(mapped);
  return mapped;
}

function trimTrailingSpace(mapped: MappedText): void {
  if (!mapped.text.endsWith(" ")) return;
  mapped.text = mapped.text.slice(0, -1);
  mapped.starts.pop();
  mapped.ends.pop();
}

function collectOccurrences(text: string, query: string): Array<{ from: number; to: number }> {
  const matches: Array<{ from: number; to: number }> = [];
  let offset = 0;

  while (offset < text.length) {
    const from = text.indexOf(query, offset);
    if (from < 0) break;
    const to = from + query.length;
    matches.push({ from, to });
    offset = from + Math.max(1, query.length);
  }

  return matches;
}

/**
 * Prefer whole-phrase matches so a multi-word query does not colour unrelated
 * occurrences of its individual words. When the exact phrase is absent, fall
 * back to each distinct query term; partial-word matches are intentional.
 */
function findNormalizedMatches(text: string, query: string): Array<{ from: number; to: number }> {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [];

  const phraseMatches = collectOccurrences(text, normalizedQuery);
  if (phraseMatches.length > 0) return phraseMatches;

  const terms = [...new Set(normalizedQuery.split(/\s+/u).filter(Boolean))];
  const matches = terms.flatMap((term) => collectOccurrences(text, term));
  return matches
    .sort((a, b) => a.from - b.from || a.to - b.to)
    .filter((match, index, all) =>
      !all.slice(0, index).some((previous) =>
        match.from < previous.to && match.to > previous.from,
      ),
    );
}

/** Finds normalized highlight ranges in a plain-text result title or excerpt. */
export function findTextHighlightRanges(text: string, query: string): SearchHighlightRange[] {
  const mapped = createMappedText(text);
  return findNormalizedMatches(mapped.text, query).flatMap(({ from, to }) => {
    const sourceFrom = mapped.starts[from];
    const sourceTo = mapped.ends[to - 1];
    return sourceFrom !== undefined && sourceTo !== undefined && sourceFrom < sourceTo
      ? [{ from: sourceFrom, to: sourceTo }]
      : [];
  });
}

/**
 * Finds document ranges using the same Persian/Arabic normalization as the
 * core search service. Offsets map normalized UTF-16 units back to ProseMirror
 * positions, including when marks split a word across adjacent text nodes.
 */
export function findSearchHighlightRanges(
  doc: ProseMirrorNode,
  query: string,
): SearchHighlightRange[] {
  const mapped: MappedText = { text: "", starts: [], ends: [] };
  let previousParent: ProseMirrorNode | null = null;

  doc.descendants((node, position, parent) => {
    if (!node.isText || typeof node.text !== "string") return;
    if (previousParent !== null && previousParent !== parent) appendNormalized(mapped, " ", position, position);
    previousParent = parent;

    for (const match of node.text.matchAll(/\P{M}\p{M}*/gu)) {
      const sourceStart = position + (match.index ?? 0);
      appendNormalized(mapped, normalizeSearchTextSegment(match[0]!), sourceStart, sourceStart + match[0]!.length);
    }
  });

  trimTrailingSpace(mapped);
  return findNormalizedMatches(mapped.text, query).flatMap(({ from, to }) => {
    const sourceFrom = mapped.starts[from];
    const sourceTo = mapped.ends[to - 1];
    return sourceFrom !== undefined && sourceTo !== undefined && sourceFrom < sourceTo
      ? [{ from: sourceFrom, to: sourceTo }]
      : [];
  });
}

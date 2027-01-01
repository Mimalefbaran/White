import {
  normalizeSearchText,
  normalizeSearchTextSegment,
  tokenizeSearchText,
} from "@kos/domain/search";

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

function trimTrailingSpace(mapped: MappedText): void {
  if (!mapped.text.endsWith(" ")) return;
  mapped.text = mapped.text.slice(0, -1);
  mapped.starts.pop();
  mapped.ends.pop();
}

function createMappedText(value: string): MappedText {
  const mapped: MappedText = { text: "", starts: [], ends: [] };
  for (const match of value.matchAll(/\P{M}\p{M}*/gu)) {
    const segment = match[0]!;
    const sourceStart = match.index ?? 0;
    appendNormalized(mapped, normalizeSearchTextSegment(segment), sourceStart, sourceStart + segment.length);
  }
  trimTrailingSpace(mapped);
  return mapped;
}

function collectOccurrences(text: string, query: string): SearchHighlightRange[] {
  const matches: SearchHighlightRange[] = [];
  let offset = 0;
  while (offset < text.length) {
    const from = text.indexOf(query, offset);
    if (from < 0) break;
    const to = from + query.length;
    matches.push({ from, to });
    offset = Math.max(to, from + 1);
  }
  return matches;
}

function findNormalizedMatches(text: string, query: string): SearchHighlightRange[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [];

  const phraseMatches = collectOccurrences(text, normalizedQuery);
  if (phraseMatches.length > 0) return phraseMatches;

  const terms = tokenizeSearchText(query);
  const matches = terms.flatMap((term) => collectOccurrences(text, term));
  const merged: SearchHighlightRange[] = [];
  for (const match of matches.sort((a, b) => a.from - b.from || a.to - b.to)) {
    const previous = merged[merged.length - 1];
    if (!previous || match.from >= previous.to) merged.push({ ...match });
    else if (match.to > previous.to) previous.to = match.to;
  }
  return merged;
}

/**
 * Maps Persian/Arabic-normalized matches back to original UTF-16 offsets so
 * diacritics, Arabic Yeh/Kaf variants and zero-width joiners remain visible.
 */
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

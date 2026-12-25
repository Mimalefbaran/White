import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

export interface SearchHighlightRange {
  from: number;
  to: number;
}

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
    .replace(/\s+/gu, " ");
}

function normalizeSearchText(value: string): string {
  return normalizeSegment(value).trim();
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
  const terms = [...new Set(normalizeSearchText(query).split(/\s+/u).filter(Boolean))];
  if (terms.length === 0) return [];

  let normalizedText = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let previousParent: ProseMirrorNode | null = null;

  const appendNormalized = (value: string, from: number, to: number) => {
    for (const character of value) {
      if (/\s/u.test(character)) {
        if (normalizedText.length > 0 && !normalizedText.endsWith(" ")) {
          normalizedText += " ";
          starts.push(from);
          ends.push(to);
        }
        continue;
      }

      normalizedText += character;
      for (let unit = 0; unit < character.length; unit += 1) {
        starts.push(from);
        ends.push(to);
      }
    }
  };

  doc.descendants((node, position, parent) => {
    if (!node.isText || typeof node.text !== "string") return;

    if (previousParent !== null && previousParent !== parent) {
      appendNormalized(" ", position, position);
    }
    previousParent = parent;

    for (const match of node.text.matchAll(/\P{M}\p{M}*/gu)) {
      const sourceStart = position + (match.index ?? 0);
      appendNormalized(
        normalizeSegment(match[0]!),
        sourceStart,
        sourceStart + match[0]!.length,
      );
    }
  });

  if (normalizedText.endsWith(" ")) {
    normalizedText = normalizedText.slice(0, -1);
    starts.pop();
    ends.pop();
  }

  const ranges: SearchHighlightRange[] = [];
  for (const term of terms) {
    let offset = 0;
    while (offset < normalizedText.length) {
      const index = normalizedText.indexOf(term, offset);
      if (index < 0) break;

      const from = starts[index];
      const to = ends[index + term.length - 1];
      if (from !== undefined && to !== undefined && from < to &&
          !ranges.some((range) => from < range.to && to > range.from)) {
        ranges.push({ from, to });
      }
      offset = index + Math.max(1, term.length);
    }
  }

  return ranges.sort((a, b) => a.from - b.from || a.to - b.to);
}

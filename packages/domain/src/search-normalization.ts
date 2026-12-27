/**
 * Canonicalizes search text consistently across the domain, core and renderer.
 * Persian/Arabic letter variants, optional marks and digits are folded before
 * matching; punctuation becomes a word boundary while C++ and C# are retained.
 */
export function normalizeSearchTextSegment(value: string): string {
  return value.normalize("NFKC")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/\u200c/gu, "")
    .replace(/\p{Cf}/gu, " ")
    .replace(/[\u0640]/gu, "")
    .replace(/ٱ/g, "ا")
    .replace(/[ك]/g, "ک")
    .replace(/[يى]/g, "ی")
    .replace(/[ةۀە]/g, "ه")
    .replace(/[۰-۹]/gu, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}\s+#]/gu, " ")
    .replace(/\s+/gu, " ");
}

/** Returns normalized, trimmed text for search queries and full note text. */
export function normalizeSearchText(value: string): string {
  return normalizeSearchTextSegment(value).trim();
}

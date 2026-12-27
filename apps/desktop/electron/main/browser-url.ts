const MAX_BROWSER_INPUT_LENGTH = 2048;

export function normalizeBrowserUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_BROWSER_INPUT_LENGTH) {
    return null;
  }

  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Resolve an address-bar value as either a URL or a web search. */
export function resolveBrowserInput(value: unknown): string | null {
  if (typeof value !== "string" || value.length > MAX_BROWSER_INPUT_LENGTH) return null;
  const input = value.trim();
  if (!input) return null;

  const explicitScheme = /^[a-z][a-z\d+.-]*:/iu.test(input);
  const hasHttpScheme = /^https?:\/\//iu.test(input);
  const looksLikeHost =
    /^(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+[\p{L}]{2,})(?::\d{1,5})?(?:[/?#].*)?$/iu.test(input);
  if (explicitScheme && !hasHttpScheme && !looksLikeHost) return null;

  if (hasHttpScheme || looksLikeHost) {
    const isLocalHost = /^(?:localhost|127(?:\.\d{1,3}){3})(?::\d{1,5})?(?:[/?#].*)?$/iu.test(input);
    const scheme = isLocalHost ? "http://" : "https://";
    return normalizeBrowserUrl(hasHttpScheme ? input : scheme + input);
  }

  return "https://duckduckgo.com/?q=" + encodeURIComponent(input);
}

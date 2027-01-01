/**
 * Identifies destinations that would leave the current document. Unsupported
 * explicit schemes are still classified as external so the editor can block
 * their default browser behavior instead of accidentally executing/navigating.
 */
export function isExternalLinkHref(href: unknown, currentUrl: string): boolean {
  if (typeof href !== "string" || href.trim().length === 0 || href.length > 4096) return false;

  try {
    const base = new URL(currentUrl);
    const target = new URL(href, base);
    if (target.protocol === "http:" || target.protocol === "https:") {
      return target.origin !== base.origin;
    }
    if (target.protocol === "mailto:" || target.protocol === "tel:") return true;
    return /^[a-z][a-z0-9+.-]*:/i.test(href);
  } catch {
    return false;
  }
}

/**
 * Resolves an href only when the user explicitly modified the click and the
 * destination is an external URL that the main process knows how to validate.
 */
export function getExternalUrlForModifiedClick(
  href: unknown,
  modifiedClick: boolean,
  currentUrl: string,
): string | null {
  if (!modifiedClick || !isExternalLinkHref(href, currentUrl) ||
      typeof href !== "string") return null;

  try {
    const target = new URL(href, currentUrl);
    if (target.username || target.password) return null;
    if (!["http:", "https:", "mailto:", "tel:"].includes(target.protocol)) return null;
    return target.toString();
  } catch {
    return null;
  }
}

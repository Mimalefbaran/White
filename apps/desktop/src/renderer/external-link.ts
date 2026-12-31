/**
 * Resolves an href only when the user explicitly modified the click and the
 * destination is an external URL that the main process knows how to validate.
 */
export function getExternalUrlForModifiedClick(
  href: unknown,
  modifiedClick: boolean,
  currentUrl: string,
): string | null {
  if (!modifiedClick || typeof href !== "string" || href.trim().length === 0 || href.length > 4096) {
    return null;
  }

  try {
    const base = new URL(currentUrl);
    const target = new URL(href, base);
    if (target.username || target.password) return null;
    if (!["http:", "https:", "mailto:", "tel:"].includes(target.protocol)) return null;

    // Same-origin links are in-app navigation, not external destinations.
    if ((target.protocol === "http:" || target.protocol === "https:") && target.origin === base.origin) {
      return null;
    }

    return target.toString();
  } catch {
    return null;
  }
}

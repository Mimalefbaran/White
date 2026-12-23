const ALLOWED_EXTERNAL_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

/**
 * Returns a canonical URL only for schemes that can safely be handed to the
 * operating system. Renderer-created windows are still denied by Electron.
 */
export function normalizeExternalUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 4096) return null;

  try {
    const url = new URL(value);
    if (!ALLOWED_EXTERNAL_PROTOCOLS.has(url.protocol)) return null;
    if (url.username || url.password) return null;

    if ((url.protocol === "http:" || url.protocol === "https:") && !url.hostname) {
      return null;
    }
    if ((url.protocol === "mailto:" || url.protocol === "tel:") && !url.pathname.trim()) {
      return null;
    }

    return url.toString();
  } catch {
    return null;
  }
}

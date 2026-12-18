export type StoredPdfAnnotation = {
  id: string;
  page: number;
  kind: "highlight" | "area" | "underline" | "strike" | "comment" | "text" | "link";
  left: number;
  top: number;
  width: number;
  height: number;
  content: string;
  targetPage?: number;
};

const STORAGE_PREFIX = "kos:pdf-annotations:v1:";

function isAnnotation(value: unknown): value is StoredPdfAnnotation {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  const kinds = ["highlight", "area", "underline", "strike", "comment", "text", "link"];
  return typeof item.id === "string"
    && Number.isInteger(item.page) && Number(item.page) > 0
    && typeof item.kind === "string" && kinds.includes(item.kind)
    && [item.left, item.top, item.width, item.height].every(
      (number) => typeof number === "number" && Number.isFinite(number)
        && number >= 0 && number <= 100,
    )
    && typeof item.content === "string" && item.content.length <= 20_000
    && (item.targetPage === undefined
      || (Number.isInteger(item.targetPage) && Number(item.targetPage) > 0));
}

/** Stable identity based on the PDF bytes, not its mutable filename or filesystem path. */
export async function createPdfAnnotationStorageKey(data: ArrayBuffer): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Secure PDF annotation storage is unavailable in this environment.");
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return STORAGE_PREFIX + fingerprint;
}

/** Corrupt or outdated local data is ignored instead of breaking PDF opening. */
export function readPdfAnnotations(
  storage: Pick<Storage, "getItem">,
  key: string,
): StoredPdfAnnotation[] {
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isAnnotation);
  } catch {
    return [];
  }
}

/** Storage failures (e.g. quota exceeded) must not interrupt reading or editing. */
export function writePdfAnnotations(
  storage: Pick<Storage, "setItem">,
  key: string,
  annotations: readonly StoredPdfAnnotation[],
): boolean {
  try {
    storage.setItem(key, JSON.stringify(annotations.filter(isAnnotation)));
    return true;
  } catch {
    return false;
  }
}

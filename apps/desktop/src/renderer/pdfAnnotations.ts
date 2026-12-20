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

/** Largest `content` a stored annotation may have; longer records are rejected on write. */
export const MAX_ANNOTATION_CONTENT = 20_000;
/** What a typed comment or text note may hold (well under the storage limit). */
export const MAX_NOTE_LENGTH = 5_000;
/** Text quoted by marks made from a selection. Every line of a selection gets its own mark. */
export const MAX_EXCERPT_LENGTH = 240;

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
    && typeof item.content === "string" && item.content.length <= MAX_ANNOTATION_CONTENT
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

/** A short, single-line quote of `text` for marks made from a selection. */
export function excerptOf(text: string, limit = MAX_EXCERPT_LENGTH): string {
  const compact = text.replace(/\s+/gu, " ").trim();
  const characters = Array.from(compact); // by code point: never splits a surrogate pair
  if (characters.length <= limit) return compact;
  let cut = characters.slice(0, Math.max(1, limit - 1)).join("");
  const lastSpace = cut.lastIndexOf(" ");
  if (lastSpace > limit * 0.6) cut = cut.slice(0, lastSpace); // prefer a word boundary
  return `${cut.trimEnd()}…`;
}

export interface LoadedPdfAnnotations {
  annotations: StoredPdfAnnotation[];
  /**
   * False when storage itself could not be read. The stored data may still be
   * intact, so the caller must not write over it with what it could not read.
   */
  readable: boolean;
}

/** Corrupt or outdated local data is ignored instead of breaking PDF opening. */
export function loadPdfAnnotations(
  storage: Pick<Storage, "getItem">,
  key: string,
): LoadedPdfAnnotations {
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return { annotations: [], readable: false };
  }
  if (!raw) return { annotations: [], readable: true };
  try {
    const parsed: unknown = JSON.parse(raw);
    return { annotations: Array.isArray(parsed) ? parsed.filter(isAnnotation) : [], readable: true };
  } catch {
    return { annotations: [], readable: true };
  }
}

export function readPdfAnnotations(
  storage: Pick<Storage, "getItem">,
  key: string,
): StoredPdfAnnotation[] {
  return loadPdfAnnotations(storage, key).annotations;
}

export type AnnotationSaveResult =
  | { ok: true }
  | { ok: false; reason: "storage-full" | "storage-unavailable" | "invalid-annotations"; dropped: number };

function isQuotaError(error: unknown): boolean {
  const name = typeof error === "object" && error !== null && "name" in error ? String(error.name) : "";
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED";
}

/**
 * Save without ever interrupting reading or editing, but say what happened:
 * valid annotations are always stored, and the result reports a storage
 * failure or any record that had to be left out.
 */
export function writePdfAnnotations(
  storage: Pick<Storage, "setItem">,
  key: string,
  annotations: readonly StoredPdfAnnotation[],
): AnnotationSaveResult {
  const valid = annotations.filter(isAnnotation);
  const dropped = annotations.length - valid.length;
  try {
    storage.setItem(key, JSON.stringify(valid));
  } catch (error) {
    return { ok: false, reason: isQuotaError(error) ? "storage-full" : "storage-unavailable", dropped };
  }
  return dropped > 0 ? { ok: false, reason: "invalid-annotations", dropped } : { ok: true };
}

export const ANNOTATIONS_UNREADABLE_NOTICE =
  "Saved annotations for this PDF could not be read, so new ones are not being saved. This keeps the existing ones from being overwritten. Reopen the PDF to try again.";

/** Reader-facing explanation for a failed save (null when everything was saved). */
export function describeAnnotationSaveIssue(result: AnnotationSaveResult): string | null {
  if (result.ok) return null;
  switch (result.reason) {
    case "storage-full":
      return "Annotations can’t be saved: this device’s local storage is full. Delete some annotations to free space. Your marks stay visible until you close this PDF.";
    case "storage-unavailable":
      return "Annotations can’t be saved right now because local storage is unavailable. Your marks stay visible until you close this PDF.";
    case "invalid-annotations":
      return `${result.dropped} annotation${result.dropped === 1 ? " was" : "s were"} not saved because ${result.dropped === 1 ? "it is" : "they are"} too long or malformed. The others were saved.`;
  }
}

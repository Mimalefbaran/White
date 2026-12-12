import { isPMNode, isUuidV7 } from "@kos/domain";
import type { SaveNoteRequest } from "../../src/shared/ipc";

export const MAX_SEARCH_QUERY_LENGTH = 200;

/** Validates an IPC payload from the renderer. The renderer is not trusted. */
export function parseSaveRequest(raw: unknown): SaveNoteRequest {
  if (raw === null || typeof raw !== "object") throw new Error("Invalid request");
  const r = raw as Record<string, unknown>;
  if (!isUuidV7(r["id"])) throw new Error("Invalid note id");
  if (typeof r["title"] !== "string") throw new Error("Invalid title");
  if (!isPMNode(r["doc"]) || r["doc"].type !== "doc") throw new Error("Invalid document");
  return { id: r["id"], title: r["title"], doc: r["doc"] };
}

/** Validates and bounds search input before it reaches the application service. */
export function parseSearchQuery(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > MAX_SEARCH_QUERY_LENGTH) {
    throw new Error("Invalid search query");
  }
  return raw.trim();
}

/** Accepts only a well-formed UUIDv7 when opening a note from a search result. */
export function parseNoteId(raw: unknown): string {
  if (!isUuidV7(raw)) throw new Error("Invalid note id");
  return raw;
}

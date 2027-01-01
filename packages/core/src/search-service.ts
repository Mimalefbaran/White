import {
  buildFtsMatchQuery,
  extractNoteSearchContent,
  extractSearchKeywords,
  MAX_RECENT_SEARCHES,
  MAX_SEARCH_QUERY_LENGTH,
  normalizeSearchText,
} from "@kos/domain/search";
import { parseNoteBody } from "@kos/domain";
import type { SearchDocument, SearchHit } from "@kos/ports";
import type { ServiceContext } from "./context.js";

const MAX_INDEXED_BODY_CHARS = 500_000;
const DEFAULT_SEARCH_LIMIT = 25;

/** Coordinates rebuilding and querying of the disposable, local note index. */
export class SearchService {
  constructor(private readonly ctx: ServiceContext) {}

  /** Rebuilds the complete index from the current live note heads. */
  rebuild(): number {
    const documents: SearchDocument[] = [];
    for (const item of this.ctx.storage.listItems()) {
      if (item.kind !== "note" || item.deletedHlc !== null) continue;
      try {
        const document = this.documentFor(item.id);
        if (document) documents.push(document);
      } catch (error) {
        // A damaged note must not prevent other notes or the workspace from opening.
        console.warn("[search] Skipped an unavailable note while rebuilding the local index:", item.id, error);
      }
    }
    try {
      this.ctx.searchIndex.rebuildSearchIndex(documents);
      return documents.length;
    } catch (error) {
      // Search is derived data; an unavailable index must never prevent the
      // canonical note workspace from opening or being edited.
      console.warn("[search] Local index rebuild failed; note storage remains available:", error);
      return 0;
    }
  }

  /** Replaces or removes one note's derived document after a local mutation. */
  syncNote(itemId: string): void {
    const item = this.ctx.storage.getItem(itemId);
    if (!item || item.kind !== "note" || item.deletedHlc !== null) {
      this.ctx.searchIndex.removeSearchDocument(itemId);
      return;
    }
    try {
      const document = this.documentFor(itemId);
      if (document) this.ctx.searchIndex.replaceSearchDocument(document);
      else this.ctx.searchIndex.removeSearchDocument(itemId);
    } catch (error) {
      this.ctx.searchIndex.removeSearchDocument(itemId);
      console.warn("[search] Could not index the latest note version:", itemId, error);
    }
  }

  searchNotes(query: string, limit = DEFAULT_SEARCH_LIMIT): SearchHit[] {
    if (typeof query !== "string" || query.length > MAX_SEARCH_QUERY_LENGTH || !buildFtsMatchQuery(query)) return [];
    return this.ctx.searchIndex.searchNotes(query, limit);
  }

  /** Returns this device's recent searches from the encrypted local database. */
  getRecentSearches(): string[] {
    return this.ctx.searchIndex.getRecentSearches();
  }

  /** Records an executed search at the source of the query, avoiding renderer write races. */
  recordRecentSearch(query: string): void {
    if (typeof query !== "string" || query.length > MAX_SEARCH_QUERY_LENGTH || !buildFtsMatchQuery(query)) {
      return;
    }
    const normalizedQuery = query.trim().replace(/\s+/gu, " ").slice(0, MAX_SEARCH_QUERY_LENGTH);
    const key = normalizeSearchText(normalizedQuery);
    if (!key) return;
    const recent = this.getRecentSearches().filter((item) => normalizeSearchText(item) !== key);
    this.ctx.searchIndex.replaceRecentSearches([normalizedQuery, ...recent].slice(0, MAX_RECENT_SEARCHES));
  }


  /** Replaces local history with normalized, bounded, de-duplicated user queries. */
  replaceRecentSearches(queries: readonly string[]): void {
    const recent: string[] = [];
    const seen = new Set<string>();
    for (const rawQuery of queries) {
      if (typeof rawQuery !== "string") continue;
      const query = rawQuery.trim().replace(/\s+/gu, " ").slice(0, MAX_SEARCH_QUERY_LENGTH);
      const normalized = normalizeSearchText(query);
      if (!query || !normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      recent.push(query);
      if (recent.length >= MAX_RECENT_SEARCHES) break;
    }
    this.ctx.searchIndex.replaceRecentSearches(recent);
  }

  private documentFor(itemId: string): SearchDocument | undefined {
    const item = this.ctx.storage.getItem(itemId);
    if (!item || item.kind !== "note" || item.deletedHlc !== null) return undefined;
    const version = this.ctx.storage.getVersion(item.headVersionId);
    if (!version) return undefined;
    const body = parseNoteBody(version.bodyRef);
    const bodyText = extractNoteSearchContent(body).slice(0, MAX_INDEXED_BODY_CHARS);
    return {
      itemId: item.id,
      versionId: version.id,
      updatedHlc: version.hlc,
      displayTitle: body.title,
      title: normalizeSearchText(body.title),
      body: normalizeSearchText(bodyText),
      keywords: extractSearchKeywords(body.title, bodyText).join(" "),
    };
  }
}

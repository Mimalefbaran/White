/** A rebuildable, derived search document for the current live note head. */
export interface SearchDocument {
  itemId: string;
  versionId: string;
  updatedHlc: string;
  /** Original title shown to the user. */
  displayTitle: string;
  /** Search-normalized title, body and extracted keyword text. */
  title: string;
  body: string;
  keywords: string;
}

export interface SearchHit {
  itemId: string;
  versionId: string;
  updatedHlc: string;
  title: string;
  /** Number of matching token occurrences across the title and note body. */
  matchCount: number;
  /** Plain text excerpt; private-use markers delimit matched terms. */
  snippet: string;
}

/** A local derived index; its contents are never appended to the source event log. */
export interface SearchIndexPort {
  replaceSearchDocument(document: SearchDocument): void;
  removeSearchDocument(itemId: string): void;
  rebuildSearchIndex(documents: readonly SearchDocument[]): void;
  searchNotes(query: string, limit?: number): SearchHit[];
  /** Device-local query history stored alongside the encrypted workspace database. */
  getRecentSearches(): string[];
  replaceRecentSearches(queries: readonly string[]): void;
}

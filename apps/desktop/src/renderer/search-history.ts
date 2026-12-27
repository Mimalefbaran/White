export const RECENT_SEARCHES_STORAGE_KEY = "kos.recent-searches.v1";
export const MAX_RECENT_SEARCHES = 10;
const MAX_SEARCH_QUERY_LENGTH = 200;

function normalizeSearchQuery(query: string): string {
  return query.trim().replace(/\s+/gu, " ").slice(0, MAX_SEARCH_QUERY_LENGTH);
}

export function addRecentSearch(recentSearches: readonly string[], query: string): string[] {
  const normalizedQuery = normalizeSearchQuery(query);
  if (!normalizedQuery) return [...recentSearches].slice(0, MAX_RECENT_SEARCHES);

  const normalizedKey = normalizedQuery.toLocaleLowerCase();
  const uniqueSearches = recentSearches
    .map(normalizeSearchQuery)
    .filter((recentSearch) => recentSearch.length > 0)
    .filter((recentSearch) => recentSearch.toLocaleLowerCase() !== normalizedKey);

  return [normalizedQuery, ...uniqueSearches].slice(0, MAX_RECENT_SEARCHES);
}

export function removeRecentSearch(recentSearches: readonly string[], query: string): string[] {
  const normalizedKey = normalizeSearchQuery(query).toLocaleLowerCase();
  if (!normalizedKey) return [...recentSearches];
  return recentSearches.filter((item) => normalizeSearchQuery(item).toLocaleLowerCase() !== normalizedKey);
}

export function parseRecentSearches(serialized: string | null): string[] {
  if (!serialized) return [];

  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!Array.isArray(parsed)) return [];

    const normalizedSearches = parsed.filter((item): item is string => typeof item === "string");
    return normalizedSearches.reduce<string[]>((recent, query) => {
      const normalizedQuery = normalizeSearchQuery(query);
      if (!normalizedQuery) return recent;
      if (recent.some((item) => item.toLocaleLowerCase() === normalizedQuery.toLocaleLowerCase())) {
        return recent;
      }
      if (recent.length >= MAX_RECENT_SEARCHES) return recent;
      recent.push(normalizedQuery);
      return recent;
    }, []);
  } catch {
    return [];
  }
}

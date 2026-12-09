export interface BookmarkListState<T> {
  items: T[];
  unavailable: boolean;
}

export function mergeBookmarkRefresh<T>(
  before: BookmarkListState<T>,
  result: PromiseSettledResult<T[]>
): BookmarkListState<T> {
  if (result.status === 'fulfilled' && Array.isArray(result.value)) {
    return { items: result.value, unavailable: false };
  }
  return { items: before.items, unavailable: true };
}

export function bookmarkRefreshMessage(formulasUnavailable: boolean, postsUnavailable: boolean): string | null {
  if (formulasUnavailable && postsUnavailable) return 'Could not refresh your bookmarks. Please try again.';
  if (formulasUnavailable) return 'Could not refresh saved formulas. Commons posts are still available.';
  if (postsUnavailable) return 'Could not refresh saved Commons posts. Formulas are still available.';
  return null;
}

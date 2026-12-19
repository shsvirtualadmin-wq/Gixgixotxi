export const TRENDING_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

export function commonsCreatedMs(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === 'string') return Date.parse(raw) || 0;
  if (raw && typeof (raw as { toMillis?: unknown }).toMillis === 'function') {
    return (raw as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function rankRecentCommonsPosts<T extends {
  id: string; createdAt?: unknown; upvotes?: number; commentCount?: number;
}>(rows: readonly T[], now = Date.now()): T[] {
  const score = (item: T, created: number) =>
    (1 + Math.max(0, item.upvotes ?? 0) * 3 + Math.max(0, item.commentCount ?? 0) * 2) /
    (1 + Math.max(0, now - created) / THREE_DAYS_MS);
  return rows.map(item => {
    const created = commonsCreatedMs(item.createdAt);
    return { item, created, score: score(item, created) };
  }).filter(row => row.created >= now - TRENDING_WINDOW_MS)
    .sort((a,b) => b.score - a.score || b.created - a.created || (a.item.id < b.item.id ? 1 : a.item.id > b.item.id ? -1 : 0))
    .map(row => row.item);
}

// Expressions reference only known schema columns, never client input.
export function recentCommonsOrderSql(now: number, hasUpvotes: boolean, hasComments: boolean): string {
  const votes = hasUpvotes ? 'MAX(0, COALESCE(upvotes, 0)) * 3' : '0';
  const comments = hasComments ? 'MAX(0, COALESCE(comment_count, 0)) * 2' : '0';
  return `(1 + ${votes} + ${comments}) / (1.0 + MAX(0, ${Math.trunc(now)} - created_at) * 1.0 / ${THREE_DAYS_MS}) DESC, created_at DESC, id DESC`;
}

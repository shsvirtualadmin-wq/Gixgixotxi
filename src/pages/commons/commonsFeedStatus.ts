type FeedRequest = { key: string; phase: 'pending' | 'ready' | 'error'; error?: string };

export type { FeedRequest };

export function commonsFeedKey(tab: string, subject: string, uid?: string | null, postId?: string | null) {
  return JSON.stringify([tab, subject, uid ?? null, tab === 'all' ? postId ?? null : null]);
}

export function commonsFeedView(queryKey: string, request: FeedRequest | undefined, postCount: number, canPage: boolean, paging: boolean) {
  if (postCount > 0) return 'posts';
  if (request?.key !== queryKey || request.phase === 'pending' || paging) return 'pending';
  if (request.phase === 'error') return 'error';
  return canPage ? 'more' : 'empty';
}

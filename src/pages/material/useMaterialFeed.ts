import { useQuery } from '@tanstack/react-query';
import { fetchCommonsPosts, getInitialCachedCommonsFeed } from '@/services/commonsService';

// Use one request across subject and library navigation. A partial Commons page
// can populate the first paint but cannot mark the full library request fresh.
export function materialQuery(uid?: string) {
  return {
    queryKey: ['material-feed', uid ?? null] as const,
    queryFn: () => fetchCommonsPosts({ feedTab: 'all', pageSize: 100, currentUid: uid }),
    staleTime: 20_000,
    gcTime: 60_000,
    retry: false,
  };
}

export function useMaterialFeed(uid?: string) {
  return useQuery({
    ...materialQuery(uid),
    initialData: () => {
      const seed = getInitialCachedCommonsFeed('all', uid);
      return seed?.posts?.length ? seed : undefined;
    },
    initialDataUpdatedAt: 0,
  });
}

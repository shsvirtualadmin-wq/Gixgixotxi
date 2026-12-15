import { useQuery } from '@tanstack/react-query';
import { fetchCommonsPosts, getInitialCachedCommonsFeed } from '@/services/commonsService';
import { isStudyMaterialPost, STUDY_MATERIAL_FEED_TAB } from '@/lib/studyMaterialFeed';

// Use one request across subject and library navigation. A partial Commons page
// can populate the first paint but cannot mark the full library request fresh.
export function materialQuery(uid?: string) {
  return {
    queryKey: ['material-resources-feed', uid ?? null] as const,
    queryFn: async () => {
      const result = await fetchCommonsPosts({
        feedTab: STUDY_MATERIAL_FEED_TAB, pageSize: 100, currentUid: uid,
      });
      return { ...result, posts: result.posts.filter(isStudyMaterialPost) };
    },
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
      const posts = seed?.posts.filter(isStudyMaterialPost);
      return seed && posts?.length ? { ...seed, posts } : undefined;
    },
    initialDataUpdatedAt: 0,
  });
}

import { useInfiniteQuery } from '@tanstack/react-query';
import { fetchCommonsPosts, type FetchCommonsPostsResult } from '@/services/commonsService';
import { isStudyMaterialPost, STUDY_MATERIAL_FEED_TAB } from '@/lib/studyMaterialFeed';

const PAGE_SIZE = 20;
export const MATERIAL_TIMEOUT = 8000;

export async function readMaterialPage(uid: string | undefined, offset: number, query: string, type: string, signal: AbortSignal) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    // Include token acquisition and body decoding in the deadline, even when
    // a dependency doesn't implement AbortSignal.
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Study material timed out. Check your connection and retry.'));
        controller.abort();
      }, MATERIAL_TIMEOUT);
    });
    const result = await Promise.race([fetchCommonsPosts({
      feedTab: STUDY_MATERIAL_FEED_TAB, pageSize: PAGE_SIZE, currentUid: uid,
      offset, searchQuery: query, type, signal: controller.signal,
    }), deadline]);
    return { ...result, posts: result.posts.filter(isStudyMaterialPost) };
  } catch (error) {
    if (!signal.aborted) console.error('[material] page request failed', { offset, error });
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}

export function materialQuery(uid?: string, query = '', type = 'all') {
  return {
    queryKey: ['material-resources-feed-v2', uid ?? null, query, type] as const,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }: { pageParam: number; signal: AbortSignal }) =>
      readMaterialPage(uid, pageParam, query, type, signal),
    getNextPageParam: (last: FetchCommonsPostsResult, _pages: FetchCommonsPostsResult[], offset: number) =>
      last.hasMore && last.lastDoc !== null && last.lastDoc > offset ? last.lastDoc : undefined,
    networkMode: 'always' as const,
    staleTime: 5 * 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  };
}

export function useMaterialFeed(uid?: string, query = '', type = 'all', enabled = true) {
  return useInfiniteQuery({ ...materialQuery(uid, query, type), enabled });
}

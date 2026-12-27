import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { normalizeCloudflarePost } from '@/services/commonsService';
import { isLiveStory, isStoryPost, storyExpiresAt } from '@/lib/storyLifetime';
import type { CommonsPost } from '@/types/commons';

const key = ['commons', 'public-stories', 'v1'] as const;
async function loadStories({ signal }: { signal: AbortSignal }) {
  const posts = new Map<string, CommonsPost>();
  let offset = 0;
  for (;;) {
    const response = await fetch(
      '/api/posts?stories=1&limit=100&offset=' + offset,
      { signal, cache: 'no-store' },
    );
    if (!response.ok) throw new Error('Story request failed');
    const page = await response.json();
    if (!page.success || !Array.isArray(page.posts))
      throw new Error('Invalid story response');
    for (const raw of page.posts) {
      const post = normalizeCloudflarePost(raw);
      if (isLiveStory(post, Date.now())) posts.set(post.id, post);
    }
    if (!page.hasMore) break;
    if (!(Number.isInteger(page.nextOffset) && page.nextOffset > offset))
      throw new Error('Invalid story cursor');
    offset = page.nextOffset;
  }
  return [...posts.values()];
}

export function useCommonsStories(
  feed: CommonsPost[],
  opened?: CommonsPost | null,
) {
  const client = useQueryClient();
  const { data, isError, isPending, refetch } = useQuery({
    queryKey: key,
    queryFn: loadStories,
    staleTime: 2 * 60_000,
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  const updateStory = useCallback(
    (post: CommonsPost, remove = false) => {
      if (!isStoryPost(post)) return;
      void client.cancelQueries({ queryKey: key });
      client.setQueryData<CommonsPost[]>(key, (previous) => {
        const rest = (previous ?? []).filter((p) => p.id !== post.id);
        return remove ? rest : [post, ...rest];
      });
      void client.invalidateQueries({ queryKey: key });
    },
    [client],
  );

  const [storyClock, setStoryClock] = useState(Date.now);
  const timeline = useMemo(() => {
    const now = Math.max(storyClock, Date.now());
    const posts = (data ?? feed)
      .filter((p) => isLiveStory(p, now))
      .sort((a, b) => storyExpiresAt(b) - storyExpiresAt(a));
    let next = Infinity;
    for (const p of [...posts, ...feed, opened]) {
      if (!p || !isStoryPost(p)) continue;
      const end = storyExpiresAt(p);
      if (end > now) next = Math.min(next, end);
    }
    return { posts, next, now };
  }, [feed, data, opened, storyClock]);

  useEffect(() => {
    const refresh = () => setStoryClock(Date.now());
    const timer = Number.isFinite(timeline.next)
      ? window.setTimeout(refresh, Math.max(0, timeline.next - Date.now()))
      : undefined;
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, [timeline]);
  return { ...timeline, updateStory, isError, isPending, refetch };
}

import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchProfileLevel, getCachedOwnProfileLevel, profileLevelUpdated } from '@/services/profileLevelService';

export function levelQuery(uid: string, own: boolean) {
  return {
    queryKey: ['profile-level', uid, own] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchProfileLevel(uid, own, signal),
    staleTime: 20_000,
    gcTime: 300_000,
    retry: false,
  };
}

export function useProfileLevel(uid: string, own: boolean, enabled: boolean, reload: number) {
  const active = Boolean(uid && enabled);
  const { data, refetch } = useQuery({
    ...levelQuery(uid, own),
    enabled: active,
    initialData: () => own && active ? getCachedOwnProfileLevel(uid) ?? undefined : undefined,
    initialDataUpdatedAt: 0,
    refetchOnWindowFocus: own,
  });
  useEffect(() => {
    if (!active || !own) return;
    const refresh = () => { void refetch(); };
    window.addEventListener(profileLevelUpdated, refresh);
    return () => window.removeEventListener(profileLevelUpdated, refresh);
  }, [active, own, refetch]);
  useEffect(() => {
    if (active && reload) void refetch();
  }, [active, reload, refetch]);
  return active ? data ?? null : null;
}

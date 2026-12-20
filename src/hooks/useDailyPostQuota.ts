import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { buildDailyPostQuotaStatus, getDailyPostWindow, type DailyPostQuotaStatus } from '@/config/postLimits';
import { fetchDailyPostQuota } from '@/services/commonsService';
import { quotaForAccount, readConfirmedPostQuota, type ConfirmedPostQuota } from '@/utils/confirmedPostQuota';

export interface UseDailyPostQuotaResult {
  quota: DailyPostQuotaStatus;
  quotaReady: boolean;
  loading: boolean;
  refreshQuota: () => Promise<void>;
  applyServerQuota: (serverQuota: Partial<DailyPostQuotaStatus> | null | undefined) => void;
  incrementLocalUsed: () => void;
}

export function useDailyPostQuota(enabled = true): UseDailyPostQuotaResult {
  const { user, isGuest, authStatus } = useAuth();
  // A resolved plan change triggers a refresh, but client plan defaults are
  // never combined with the server's used count.
  const { plan, planLoaded } = useEffectivePlan();
  const uid = enabled && authStatus === 'authenticated' && !isGuest &&
    user?.uid && !user.uid.startsWith('guest_') ? user.uid : null;
  const liveUid = useRef(uid);
  liveUid.current = uid;
  const request = useRef(0);
  const [snapshot, setSnapshot] = useState<(ConfirmedPostQuota & { uid: string }) | null>(null);
  const [nowMs, setNowMs] = useState(Date.now);
  const [loading, setLoading] = useState(false);

  const applyServerQuota = useCallback((value: Partial<DailyPostQuotaStatus> | null | undefined) => {
    const now = Date.now();
    const confirmed = readConfirmedPostQuota(value, now);
    if (!uid || liveUid.current !== uid || !confirmed) return;
    request.current += 1; // An earlier GET cannot overwrite a completed publish/429 response.
    setSnapshot({ uid, ...confirmed });
    setNowMs(now);
    setLoading(false);
  }, [uid]);

  const incrementLocalUsed = useCallback(() => {
    const now = Date.now();
    if (!uid || liveUid.current !== uid) return;
    request.current += 1;
    setSnapshot(prev => prev?.uid === uid && prev.dateKey === getDailyPostWindow(now).dateKey
      ? { ...prev, usedToday: prev.usedToday + 1 } : prev);
    setNowMs(now);
    setLoading(false);
  }, [uid]);

  const refreshQuota = useCallback(async () => {
    if (!uid || liveUid.current !== uid) return;
    const id = ++request.current;
    setLoading(true);
    try {
      const result = await fetchDailyPostQuota();
      if (request.current === id && liveUid.current === uid) applyServerQuota(result);
    } catch {
      // The publish API retains the final quota check when the read is unavailable.
    } finally {
      if (request.current === id && liveUid.current === uid) setLoading(false);
    }
  }, [uid, applyServerQuota]);

  const effectivePlan = planLoaded ? plan : null;
  const day = getDailyPostWindow(nowMs).dateKey;
  useEffect(() => {
    void refreshQuota();
    return () => { request.current += 1; };
  }, [refreshQuota, effectivePlan, day]);

  useEffect(() => {
    if (!uid) return;
    const onQuotaEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ uid?: string; quota?: Partial<DailyPostQuotaStatus> }>).detail;
      if (detail?.uid === uid) applyServerQuota(detail.quota);
    };
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    window.addEventListener('boardly:post-quota-updated', onQuotaEvent);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('boardly:post-quota-updated', onQuotaEvent);
    };
  }, [uid, applyServerQuota]);

  const confirmed = quotaForAccount(snapshot, uid, nowMs);
  return {
    // This shape is only used for countdown display while unknown; callers
    // check quotaReady before rendering plan/count or enforcing the limit.
    quota: confirmed ?? buildDailyPostQuotaStatus({ plan: null, usedToday: 0, nowMs }),
    quotaReady: confirmed !== null,
    loading: Boolean(uid && loading),
    refreshQuota,
    applyServerQuota,
    incrementLocalUsed,
  };
}

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { usePlansConfig } from '@/hooks/usePlansConfig';
import {
  buildFallbackCreditsStatus,
  cacheAiCreditsStatus,
  fetchAiCreditsStatus,
  getCachedAiCreditsStatus,
  incrementLocalMonthlyAiCreditsUsed,
  syncLocalMonthlyAiCreditsUsed,
  type AiCreditsStatus,
} from '@/services/aiMentorsService';
import { getPktMonthKey, getPktMonthResetInfo } from '@/utils/aiMentorsLogic';

export function useAiCredits() {
  const { user, isGuest, isSuperAdmin } = useAuth();
  const { plan, isPro, isPlus, isMax, source } = useEffectivePlan();
  const { config: plansConfig } = usePlansConfig();

  const uid = user?.uid || null;
  const fallback = buildFallbackCreditsStatus({
    uid,
    plan,
    isPro,
    isPlus,
    isMax,
    isSuperAdmin,
    source,
    plansConfig,
  });

  const [status, setStatus] = useState<AiCreditsStatus>(() => {
    const cached = getCachedAiCreditsStatus(uid);
    if (
      cached &&
      cached.plan === fallback.plan &&
      cached.isSuperAdmin === fallback.isSuperAdmin &&
      cached.monthlyLimit === fallback.monthlyLimit
    ) {
      return cached;
    }
    return fallback;
  });
  const [loading, setLoading] = useState<boolean>(false);
  const [resetLabel, setResetLabel] = useState<string>(
    () => getPktMonthResetInfo().countdownLabel
  );

  // Sync live plan or config/plans changes immediately (e.g. when Pro, Plus, or Max activates)
  useEffect(() => {
    setStatus((prev) => {
      if (
        prev.plan === fallback.plan &&
        prev.isPro === fallback.isPro &&
        prev.isPlus === fallback.isPlus &&
        prev.isMax === fallback.isMax &&
        prev.isSuperAdmin === fallback.isSuperAdmin &&
        prev.monthlyLimit === fallback.monthlyLimit
      ) {
        return prev;
      }
      return {
        ...prev,
        isPro: fallback.isPro,
        isPlus: fallback.isPlus,
        isMax: fallback.isMax,
        isPaid: fallback.isPaid,
        isSuperAdmin: fallback.isSuperAdmin,
        isUnlimited: fallback.isUnlimited,
        deepMaxUnlocked: fallback.deepMaxUnlocked,
        plan: fallback.plan,
        source: fallback.source,
        dailyLimit: fallback.monthlyLimit,
        monthlyLimit: fallback.monthlyLimit,
        creditsLeft: fallback.isUnlimited
          ? fallback.monthlyLimit
          : Math.max(0, fallback.monthlyLimit - prev.creditsUsed),
      };
    });
  }, [
    fallback.plan,
    fallback.isPro,
    fallback.isPlus,
    fallback.isMax,
    fallback.isPaid,
    fallback.isSuperAdmin,
    fallback.isUnlimited,
    fallback.deepMaxUnlocked,
    fallback.source,
    fallback.monthlyLimit,
  ]);

  const refresh = useCallback(async () => {
    if (!uid || isGuest || uid.startsWith('guest_')) return;
    setLoading(true);
    try {
      const live = await fetchAiCreditsStatus(uid, {
        plan,
        isPro,
        isPlus,
        isMax,
        isSuperAdmin,
        source,
        plansConfig,
      });
      setStatus(live);
    } catch {
      // Keep fallback / cached state if server is temporarily unavailable
    } finally {
      setLoading(false);
    }
  }, [uid, isGuest, plan, isPro, isPlus, isMax, isSuperAdmin, source, plansConfig]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Listen for cross-component credit updates (e.g. after sending an AI message)
  useEffect(() => {
    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<AiCreditsStatus>).detail;
      if (detail) setStatus(detail);
    };
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener('boardly:ai-credits-updated', onUpdated);
    window.addEventListener('boardly:plan-refresh', onFocus);
    return () => {
      window.removeEventListener('boardly:ai-credits-updated', onUpdated);
      window.removeEventListener('boardly:plan-refresh', onFocus);
    };
  }, [refresh]);

  // Keep monthly PKT reset countdown fresh every 60s
  useEffect(() => {
    const updateClock = () => setResetLabel(getPktMonthResetInfo().countdownLabel);
    updateClock();
    const id = window.setInterval(updateClock, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const applyServerUpdate = useCallback(
    (patch: {
      creditsLeft?: number;
      creditsUsed?: number;
      dailyLimit?: number;
      monthlyLimit?: number;
      isUnlimited?: boolean;
      cost?: number;
      resetAt?: string;
      dateKey?: string;
    }) => {
      setStatus((prev) => {
        const monthKey = getPktMonthKey();
        const nextLimit = prev.monthlyLimit;
        const nextUnlimited = patch.isUnlimited ?? prev.isUnlimited;
        const cost = Math.max(1, Number(patch.cost || 1));

        let nextUsed: number;
        if (nextUnlimited) {
          nextUsed = 0;
        } else if (
          typeof patch.creditsUsed === 'number' &&
          Number.isFinite(patch.creditsUsed) &&
          patch.creditsUsed > prev.creditsUsed
        ) {
          nextUsed = syncLocalMonthlyAiCreditsUsed(uid, patch.creditsUsed, monthKey);
        } else {
          nextUsed = incrementLocalMonthlyAiCreditsUsed(uid, cost, monthKey);
        }

        const nextLeft = nextUnlimited
          ? nextLimit
          : Math.max(0, nextLimit - nextUsed);

        const next: AiCreditsStatus = {
          ...prev,
          creditsLeft: nextLeft,
          creditsUsed: nextUsed,
          dailyLimit: nextLimit,
          monthlyLimit: nextLimit,
          isUnlimited: nextUnlimited,
          resetAt: prev.resetAt,
          dateKey: monthKey,
          syncedFromServer: true,
        };
        cacheAiCreditsStatus(uid, next);
        return next;
      });
    },
    [uid]
  );

  return {
    credits: status,
    remaining: status.creditsLeft,
    used: status.creditsUsed,
    limit: status.monthlyLimit,
    monthlyLimit: status.monthlyLimit,
    unlimited: status.isUnlimited,
    plan: status.plan,
    isPro: status.isPro,
    isPlus: status.isPlus,
    isMax: status.isMax,
    isPaid: status.isPaid,
    deepMaxUnlocked: status.deepMaxUnlocked,
    resetCountdown: resetLabel,
    loading,
    resetLabel,
    refresh,
    applyServerUpdate,
  };
}

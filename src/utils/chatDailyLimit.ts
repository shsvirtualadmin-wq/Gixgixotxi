/**
 * Daily Direct Chat Message Limit Enforcement
 * Reads solely from BOARDLY_PLANS in src/lib/planTier.ts:
 * Free: 50/day · Pro: 200/day · Plus: 500/day · Max: 1,000/day (resets midnight PKT).
 */

import { BOARDLY_PLANS, normalizePlanTier, type PlanTier } from '@/lib/planTier';
import { getDailyPostWindow } from '@/config/postLimits';

const LOCAL_CHAT_DAILY_PREFIX = 'boardly_chat_msgs_daily_v1:';

export const CHAT_DAILY_LIMITS: Record<PlanTier, number> = {
  free: BOARDLY_PLANS.free.limits.chatMessagesPerDay,
  pro: BOARDLY_PLANS.pro.limits.chatMessagesPerDay,
  plus: BOARDLY_PLANS.plus.limits.chatMessagesPerDay,
  max: BOARDLY_PLANS.max.limits.chatMessagesPerDay,
};

export interface DailyChatQuotaStatus {
  plan: PlanTier;
  limit: number;
  usedToday: number;
  remaining: number;
  limitReached: boolean;
  dateKey: string;
  resetCountdown: string;
  resetTimeLabel: string;
}

export class DailyChatLimitError extends Error {
  code = 'DAILY_CHAT_LIMIT_EXCEEDED';
  usedToday: number;
  limit: number;
  plan: PlanTier;
  resetCountdown: string;

  constructor(quota: DailyChatQuotaStatus) {
    const upgradeHint =
      quota.plan === 'free'
        ? `Upgrade to Pro (${CHAT_DAILY_LIMITS.pro}/day), Plus (${CHAT_DAILY_LIMITS.plus}/day), or Max (${CHAT_DAILY_LIMITS.max.toLocaleString()}/day).`
        : quota.plan === 'pro'
          ? `Upgrade to Plus (${CHAT_DAILY_LIMITS.plus}/day) or Max (${CHAT_DAILY_LIMITS.max.toLocaleString()}/day).`
          : quota.plan === 'plus'
            ? `Upgrade to Max (${CHAT_DAILY_LIMITS.max.toLocaleString()}/day).`
            : 'Your daily chat quota refreshes automatically at midnight PKT.';
    super(
      `Daily chat limit reached (${quota.usedToday}/${quota.limit.toLocaleString()} messages). Resets in ${quota.resetCountdown} (${quota.resetTimeLabel}). ${upgradeHint}`
    );
    this.name = 'DailyChatLimitError';
    this.usedToday = quota.usedToday;
    this.limit = quota.limit;
    this.plan = quota.plan;
    this.resetCountdown = quota.resetCountdown;
  }
}

export function getChatDailyLimitForPlan(plan?: PlanTier | string | null): number {
  return CHAT_DAILY_LIMITS[normalizePlanTier(plan)];
}

export function getLocalDailyChatMessagesUsed(
  uid?: string | null,
  nowMs: number = Date.now()
): number {
  if (!uid || typeof window === 'undefined') return 0;
  const { dateKey } = getDailyPostWindow(nowMs);
  try {
    const raw = localStorage.getItem(`${LOCAL_CHAT_DAILY_PREFIX}${uid}:${dateKey}`);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function getDailyChatQuotaStatus(params: {
  uid?: string | null;
  plan?: PlanTier | string | null;
  nowMs?: number;
}): DailyChatQuotaStatus {
  const nowMs = params.nowMs ?? Date.now();
  const plan = normalizePlanTier(params.plan);
  const limit = getChatDailyLimitForPlan(plan);
  const windowInfo = getDailyPostWindow(nowMs);
  const usedToday = getLocalDailyChatMessagesUsed(params.uid, nowMs);
  const remaining = Math.max(0, limit - usedToday);
  return {
    plan,
    limit,
    usedToday,
    remaining,
    limitReached: usedToday >= limit,
    dateKey: windowInfo.dateKey,
    resetCountdown: windowInfo.resetCountdown,
    resetTimeLabel: windowInfo.resetTimeLabel,
  };
}

export function recordDailyChatMessageSent(
  uid?: string | null,
  plan?: PlanTier | string | null,
  nowMs: number = Date.now()
): DailyChatQuotaStatus {
  const windowInfo = getDailyPostWindow(nowMs);
  const nextCount = getLocalDailyChatMessagesUsed(uid, nowMs) + 1;
  if (uid && typeof window !== 'undefined') {
    try {
      localStorage.setItem(`${LOCAL_CHAT_DAILY_PREFIX}${uid}:${windowInfo.dateKey}`, String(nextCount));
    } catch {
      // ignore storage errors
    }
  }
  const status = getDailyChatQuotaStatus({ uid, plan, nowMs });
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('boardly:chat-quota-updated', { detail: status }));
    } catch {
      // ignore
    }
  }
  return status;
}

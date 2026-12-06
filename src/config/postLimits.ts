/**
 * ============================================================================
 * BOARDLY TIERED DAILY POST LIMITS — SINGLE SOURCE OF TRUTH
 * ============================================================================
 * Concrete numeric limits for all 4 tiers (Free, Pro, Plus, Max).
 * Daily reset timezone: Asia/Karachi (PKT, fixed UTC+05:00, no DST).
 */

import {
  BOARDLY_PLANS,
  getEffectiveUserPlan,
  getPlan,
  normalizePlanTier,
  type CrewLikeDoc,
  type PlanLikeUser,
  type PlanTier,
} from '../lib/planTier';

export const POST_LIMITS = {
  free: BOARDLY_PLANS.free.limits.commonsPostsPerDay,
  pro: BOARDLY_PLANS.pro.limits.commonsPostsPerDay,
  plus: BOARDLY_PLANS.plus.limits.commonsPostsPerDay,
  max: BOARDLY_PLANS.max.limits.commonsPostsPerDay,
} as const;

export const POST_LIMIT_TIMEZONE = 'Asia/Karachi' as const;
export const POST_LIMIT_TIMEZONE_OFFSET_MS = 5 * 60 * 60 * 1000;
export const POST_LIMIT_RESET_TIME_LABEL = '12:00 AM PKT' as const;

export interface DailyPostWindow {
  dateKey: string;
  windowStartMs: number;
  resetAtMs: number;
  resetAtIso: string;
  msUntilReset: number;
  resetCountdown: string;
  resetTimeLabel: string;
  timezone: typeof POST_LIMIT_TIMEZONE;
}

export interface DailyPostQuotaStatus {
  plan: PlanTier;
  limit: number | null;
  isUnlimited: boolean;
  usedToday: number;
  remaining: number | null;
  limitReached: boolean;
  dateKey: string;
  windowStartMs: number;
  resetAtMs: number;
  resetAtIso: string;
  resetCountdown: string;
  resetTimeLabel: string;
  timezone: typeof POST_LIMIT_TIMEZONE;
  upgradeTarget: 'pro' | 'plus' | 'max' | null;
}

export function getDailyPostWindow(nowMs: number = Date.now()): DailyPostWindow {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const pktNow = new Date(safeNow + POST_LIMIT_TIMEZONE_OFFSET_MS);
  const year = pktNow.getUTCFullYear();
  const month = pktNow.getUTCMonth();
  const day = pktNow.getUTCDate();

  const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const windowStartMs = Date.UTC(year, month, day, 0, 0, 0, 0) - POST_LIMIT_TIMEZONE_OFFSET_MS;
  const resetAtMs = Date.UTC(year, month, day + 1, 0, 0, 0, 0) - POST_LIMIT_TIMEZONE_OFFSET_MS;
  const msUntilReset = Math.max(0, resetAtMs - safeNow);

  const totalMinutes = Math.max(1, Math.ceil(msUntilReset / (60 * 1000)));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const resetCountdown = hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;

  return {
    dateKey,
    windowStartMs,
    resetAtMs,
    resetAtIso: new Date(resetAtMs).toISOString(),
    msUntilReset,
    resetCountdown,
    resetTimeLabel: POST_LIMIT_RESET_TIME_LABEL,
    timezone: POST_LIMIT_TIMEZONE,
  };
}

export const PLAN_LABELS: Record<PlanTier, 'Free' | 'Pro' | 'Plus' | 'Max'> = {
  free: 'Free',
  pro: 'Pro',
  plus: 'Plus',
  max: 'Max',
};

export function getUserPlanTier(
  user: PlanLikeUser | PlanTier | string | null | undefined,
  crew?: CrewLikeDoc | null,
  nowMs: number = Date.now()
): PlanTier {
  if (!user) return 'free';
  if (typeof user === 'string') {
    return normalizePlanTier(user);
  }
  return crew ? getEffectiveUserPlan(user, crew, nowMs) : getPlan(user, nowMs);
}

export function getPlanDisplayLabel(
  userOrPlan: PlanLikeUser | PlanTier | string | null | undefined,
  crew?: CrewLikeDoc | null,
  nowMs: number = Date.now()
): 'Free' | 'Pro' | 'Plus' | 'Max' {
  const tier = getUserPlanTier(userOrPlan, crew, nowMs);
  return PLAN_LABELS[tier];
}

export function getPostLimitForPlan(plan: PlanTier | string | null | undefined): number {
  const tier = normalizePlanTier(plan);
  return POST_LIMITS[tier];
}

export function getPostLimit(
  user: PlanLikeUser | PlanTier | string | null | undefined,
  crew?: CrewLikeDoc | null,
  nowMs: number = Date.now()
): number {
  return getPostLimitForPlan(getUserPlanTier(user, crew, nowMs));
}

export function buildDailyPostQuotaStatus(params: {
  plan: PlanTier | string | null | undefined;
  usedToday: number;
  nowMs?: number;
}): DailyPostQuotaStatus {
  const plan = normalizePlanTier(params.plan);
  const usedToday = Math.max(0, Math.floor(Number(params.usedToday) || 0));
  const windowInfo = getDailyPostWindow(params.nowMs ?? Date.now());
  const rawLimit = getPostLimitForPlan(plan);
  const limit = rawLimit;
  const remaining = Math.max(0, rawLimit - usedToday);
  const limitReached = usedToday >= rawLimit;
  const upgradeTarget: 'pro' | 'plus' | 'max' | null =
    plan === 'free' ? 'pro' : plan === 'pro' ? 'plus' : plan === 'plus' ? 'max' : null;

  return {
    plan,
    limit,
    isUnlimited: false,
    usedToday,
    remaining,
    limitReached,
    dateKey: windowInfo.dateKey,
    windowStartMs: windowInfo.windowStartMs,
    resetAtMs: windowInfo.resetAtMs,
    resetAtIso: windowInfo.resetAtIso,
    resetCountdown: windowInfo.resetCountdown,
    resetTimeLabel: windowInfo.resetTimeLabel,
    timezone: windowInfo.timezone,
    upgradeTarget,
  };
}

export function formatPostLimitReachedMessage(quota: DailyPostQuotaStatus): string {
  const planLabel =
    quota.plan === 'max'
      ? 'Boardly Max'
      : quota.plan === 'plus'
        ? 'Boardly Plus'
        : quota.plan === 'pro'
          ? 'Boardly Pro'
          : 'Free';
  const cap = quota.limit ?? POST_LIMITS.free;
  const upgradeHint =
    quota.plan === 'free'
      ? `Upgrade to Pro (${POST_LIMITS.pro}/day), Plus (${POST_LIMITS.plus}/day), or Max (${POST_LIMITS.max}/day) for higher daily limits.`
      : quota.plan === 'pro'
        ? `Upgrade to Plus (${POST_LIMITS.plus}/day) or Max (${POST_LIMITS.max}/day) for higher daily limits.`
        : quota.plan === 'plus'
          ? `Upgrade to Boardly Max (${POST_LIMITS.max}/day) for higher daily limits.`
          : 'Your daily quota refreshes automatically at midnight PKT.';
  return `You've reached your ${planLabel} limit of ${cap} posts today. Your limit resets in ${quota.resetCountdown} (${quota.resetTimeLabel}). ${upgradeHint}`;
}

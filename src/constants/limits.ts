/**
 * Boardly Plan Quotas & Limits
 * Reads solely from BOARDLY_PLANS in src/lib/planTier.ts (single source of truth).
 */

import { BOARDLY_PLANS, normalizePlanTier, type PlanTier } from '../lib/planTier';

export const DAILY_TEST_LIMITS: Record<PlanTier, number> = {
  free: BOARDLY_PLANS.free.limits.testsPerDay,
  pro: BOARDLY_PLANS.pro.limits.testsPerDay,
  plus: BOARDLY_PLANS.plus.limits.testsPerDay,
  max: BOARDLY_PLANS.max.limits.testsPerDay,
};

export const DAILY_CHAT_LIMITS: Record<PlanTier, number> = {
  free: BOARDLY_PLANS.free.limits.chatMessagesPerDay,
  pro: BOARDLY_PLANS.pro.limits.chatMessagesPerDay,
  plus: BOARDLY_PLANS.plus.limits.chatMessagesPerDay,
  max: BOARDLY_PLANS.max.limits.chatMessagesPerDay,
};

export const HOURLY_PDF_LIMITS: Record<PlanTier, number> = {
  free: BOARDLY_PLANS.free.limits.pdfDownloadsPerHour,
  pro: BOARDLY_PLANS.pro.limits.pdfDownloadsPerHour,
  plus: BOARDLY_PLANS.plus.limits.pdfDownloadsPerHour,
  max: BOARDLY_PLANS.max.limits.pdfDownloadsPerHour,
};

export function getDailyTestLimitForPlan(plan?: PlanTier | string | null): number {
  return DAILY_TEST_LIMITS[normalizePlanTier(plan)];
}

export function getDailyChatLimitForPlan(plan?: PlanTier | string | null): number {
  return DAILY_CHAT_LIMITS[normalizePlanTier(plan)];
}

export function getHourlyPdfLimitForPlan(plan?: PlanTier | string | null): number {
  return HOURLY_PDF_LIMITS[normalizePlanTier(plan)];
}

export const FREE_DAILY_TESTS = BOARDLY_PLANS.free.limits.testsPerDay;
export const FREE_DAILY_TOKEN_LIMIT = BOARDLY_PLANS.free.limits.aiCreditsPerMonth;
export const FREE_DAILY_ARENA_LIMIT = 3;
export const MAX_CREW_MEMBERS = 10;

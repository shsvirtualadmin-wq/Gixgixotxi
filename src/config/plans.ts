/**
 * Single source of truth for Boardly Free, Pro, Plus, and Max plans, pricing, Koban conversion rate,
 * concrete daily/monthly limits (zero "Unlimited" claims), expiry extension math, and refund policy.
 */

import {
  BOARDLY_PLANS,
  DEFAULT_PLANS_CONFIG,
  KOBANS_PER_PKR as CORE_KOBANS_PER_PKR,
  MAX_ALREADY_INCLUDES_LOWER_MSG,
  PKT_OFFSET_MS,
  PLUS_ALREADY_INCLUDES_PRO_MSG,
  calculatePlanExpiryPkt,
  computeAnnualPrice,
  computeProToPlusCreditDays,
  formatPktDateLabel,
  getBillingFromPlanId,
  getPktCalendarDaysLeft,
  getPktDateParts,
  getPlan,
  getPlanTierFromPlanId,
  isExaminerUser,
  normalizePlansConfig,
  parsePlanExpiryMs,
  pktEndOfDayMs,
  planRank,
  type CalculatePlanExpiryInput,
  type CalculatePlanExpiryResult,
  type PaidPlanId,
  type PaidPlanTier,
  type PlanTier,
  type PlansConfigDoc,
} from '../lib/planTier';

export {
  BOARDLY_PLANS,
  PKT_OFFSET_MS,
  PLUS_ALREADY_INCLUDES_PRO_MSG,
  MAX_ALREADY_INCLUDES_LOWER_MSG,
  calculatePlanExpiryPkt,
  computeAnnualPrice,
  computeProToPlusCreditDays,
  formatPktDateLabel,
  getPktCalendarDaysLeft,
  getPktDateParts,
  pktEndOfDayMs,
};
export type {
  CalculatePlanExpiryInput,
  CalculatePlanExpiryResult,
  PaidPlanId,
  PaidPlanTier,
  PlanTier,
  PlansConfigDoc,
};

export const KOBANS_PER_PKR = CORE_KOBANS_PER_PKR;

export const REFUND_POLICY_TEXT =
  'All Boardly Pro, Plus, and Max purchases are final and non-refundable once submitted or activated.';

export type ProPlanId = PaidPlanId;
export type AnyPlanId = 'free' | PaidPlanId;

export interface ProPlanConfig {
  id: PaidPlanId;
  tier: PaidPlanTier;
  slug: 'monthly' | 'annual';
  name: string;
  shortName: string;
  duration_days: number;
  price_pkr: number;
  price_kobans: number;
  regular_price_pkr?: number;
  regular_price_kobans?: number;
  ai_credits_per_day: number;
  cadenceLabel: string;
  description: string;
  badge?: string;
  features: string[];
}

export interface BasePlanDisplayConfig {
  id: 'free';
  name: string;
  shortName: string;
  duration_days: number;
  price_pkr: number;
  price_kobans: number;
  cadenceLabel: string;
  description: string;
  features: string[];
}

export interface PlansCatalog {
  free: BasePlanDisplayConfig;
  pro_monthly: ProPlanConfig;
  pro_annual: ProPlanConfig;
  plus_monthly: ProPlanConfig;
  plus_annual: ProPlanConfig;
  max_monthly: ProPlanConfig;
  max_annual: ProPlanConfig;
}

export const ANNUAL_SAVINGS_PERCENT = DEFAULT_PLANS_CONFIG.annualDiscountPercent;
export const ANNUAL_SAVINGS_BADGE = `Save ${ANNUAL_SAVINGS_PERCENT}%`;

export function buildPlansCatalog(rawConfig?: Partial<PlansConfigDoc> | null): PlansCatalog {
  const cfg = normalizePlansConfig(rawConfig as Record<string, any> | null);
  const discount = cfg.annualDiscountPercent;
  const savingsBadge = `Save ${discount}%`;

  const proMonthlyPkr = cfg.pro.pricePkrMonthly;
  const proMonthlyKobans = cfg.pro.priceKobansMonthly;
  const proAnnualRegularPkr = proMonthlyPkr * 12;
  const proAnnualPkr = computeAnnualPrice(proMonthlyPkr, discount);
  const proAnnualRegularKobans = proMonthlyKobans * 12;
  const proAnnualKobans = computeAnnualPrice(proMonthlyKobans, discount);

  const plusMonthlyPkr = cfg.plus.pricePkrMonthly;
  const plusMonthlyKobans = cfg.plus.priceKobansMonthly;
  const plusAnnualRegularPkr = plusMonthlyPkr * 12;
  const plusAnnualPkr = computeAnnualPrice(plusMonthlyPkr, discount);
  const plusAnnualRegularKobans = plusMonthlyKobans * 12;
  const plusAnnualKobans = computeAnnualPrice(plusMonthlyKobans, discount);

  const maxMonthlyPkr = cfg.max.pricePkrMonthly;
  const maxMonthlyKobans = cfg.max.priceKobansMonthly;
  const maxAnnualRegularPkr = maxMonthlyPkr * 12;
  const maxAnnualPkr = computeAnnualPrice(maxMonthlyPkr, discount);
  const maxAnnualRegularKobans = maxMonthlyKobans * 12;
  const maxAnnualKobans = computeAnnualPrice(maxMonthlyKobans, discount);

  return {
    free: {
      id: 'free',
      name: 'Free',
      shortName: 'Free',
      duration_days: 0,
      price_pkr: 0,
      price_kobans: 0,
      cadenceLabel: '/ forever',
      description: BOARDLY_PLANS.free.tagline,
      features: [
        `${cfg.free.aiCreditsPerDay} AI Mentor credits per day (${(cfg.free.aiCreditsPerDay * 30).toLocaleString()} / month)`,
        `${BOARDLY_PLANS.free.limits.practiceTestsPerDay} Practice Tests per day`,
        `${BOARDLY_PLANS.free.limits.grandLineMocksPerDay} Grand Line Mocks per day`,
        `${BOARDLY_PLANS.free.limits.commonsPostsPerDay} Commons posts per day`,
        `${BOARDLY_PLANS.free.limits.chatMessagesPerDay} Chat messages per day`,
        `${BOARDLY_PLANS.free.limits.pdfDownloadsPerHour} PDF downloads per hour`,
      ],
    },
    pro_monthly: {
      id: 'pro_monthly',
      tier: 'pro',
      slug: 'monthly',
      name: 'Boardly Pro · Monthly',
      shortName: 'Pro Monthly',
      duration_days: 30,
      price_pkr: proMonthlyPkr,
      price_kobans: proMonthlyKobans,
      ai_credits_per_day: cfg.pro.aiCreditsPerDay,
      cadenceLabel: '/ month',
      description: BOARDLY_PLANS.pro.tagline,
      badge: 'POPULAR',
      features: [
        `${cfg.pro.aiCreditsPerDay} AI Mentor credits per day (${(cfg.pro.aiCreditsPerDay * 30).toLocaleString()} / month)`,
        `${BOARDLY_PLANS.pro.limits.practiceTestsPerDay} Practice Tests per day`,
        `${BOARDLY_PLANS.pro.limits.grandLineMocksPerDay} Grand Line Mocks per day`,
        `${BOARDLY_PLANS.pro.limits.commonsPostsPerDay} Commons posts per day`,
        `${BOARDLY_PLANS.pro.limits.chatMessagesPerDay} Chat messages per day`,
        `${BOARDLY_PLANS.pro.limits.pdfDownloadsPerHour} PDF downloads per hour`,
        'Ad-free experience & Pro Plan Seal',
      ],
    },
    pro_annual: {
      id: 'pro_annual',
      tier: 'pro',
      slug: 'annual',
      name: 'Boardly Pro · Annual',
      shortName: 'Pro Annual',
      duration_days: 365,
      price_pkr: proAnnualPkr,
      price_kobans: proAnnualKobans,
      regular_price_pkr: proAnnualRegularPkr,
      regular_price_kobans: proAnnualRegularKobans,
      ai_credits_per_day: cfg.pro.aiCreditsPerDay,
      cadenceLabel: '/ year',
      description: `365 days of Boardly Pro (${savingsBadge} vs monthly).`,
      badge: `Popular · ${savingsBadge}`,
      features: [
        `${cfg.pro.aiCreditsPerDay} AI Mentor credits per day (${(cfg.pro.aiCreditsPerDay * 30).toLocaleString()} / month)`,
        `${BOARDLY_PLANS.pro.limits.practiceTestsPerDay} Practice Tests per day`,
        `${BOARDLY_PLANS.pro.limits.grandLineMocksPerDay} Grand Line Mocks per day`,
        `${BOARDLY_PLANS.pro.limits.commonsPostsPerDay} Commons posts per day`,
        `${BOARDLY_PLANS.pro.limits.chatMessagesPerDay} Chat messages per day`,
        'Ad-free experience & Pro Plan Seal',
      ],
    },
    plus_monthly: {
      id: 'plus_monthly',
      tier: 'plus',
      slug: 'monthly',
      name: 'Boardly Plus · Monthly',
      shortName: 'Plus Monthly',
      duration_days: 30,
      price_pkr: plusMonthlyPkr,
      price_kobans: plusMonthlyKobans,
      ai_credits_per_day: cfg.plus.aiCreditsPerDay,
      cadenceLabel: '/ month',
      description: BOARDLY_PLANS.plus.tagline,
      badge: 'BEST VALUE',
      features: [
        `${cfg.plus.aiCreditsPerDay} AI Mentor credits per day (${(cfg.plus.aiCreditsPerDay * 30).toLocaleString()} / month)`,
        `${BOARDLY_PLANS.plus.limits.practiceTestsPerDay} Practice Tests per day`,
        `${BOARDLY_PLANS.plus.limits.grandLineMocksPerDay} Grand Line Mocks per day`,
        `${BOARDLY_PLANS.plus.limits.commonsPostsPerDay} Commons posts per day`,
        `${BOARDLY_PLANS.plus.limits.chatMessagesPerDay} Chat messages per day`,
        `${BOARDLY_PLANS.plus.limits.pdfDownloadsPerHour} PDF downloads per hour`,
        'Ad-free experience & Plus Plan Seal',
      ],
    },
    plus_annual: {
      id: 'plus_annual',
      tier: 'plus',
      slug: 'annual',
      name: 'Boardly Plus · Annual',
      shortName: 'Plus Annual',
      duration_days: 365,
      price_pkr: plusAnnualPkr,
      price_kobans: plusAnnualKobans,
      regular_price_pkr: plusAnnualRegularPkr,
      regular_price_kobans: plusAnnualRegularKobans,
      ai_credits_per_day: cfg.plus.aiCreditsPerDay,
      cadenceLabel: '/ year',
      description: `365 days of Boardly Plus (${savingsBadge} vs monthly).`,
      badge: `Best value · ${savingsBadge}`,
      features: [
        `${cfg.plus.aiCreditsPerDay} AI Mentor credits per day (${(cfg.plus.aiCreditsPerDay * 30).toLocaleString()} / month)`,
        `${BOARDLY_PLANS.plus.limits.practiceTestsPerDay} Practice Tests per day`,
        `${BOARDLY_PLANS.plus.limits.grandLineMocksPerDay} Grand Line Mocks per day`,
        `${BOARDLY_PLANS.plus.limits.commonsPostsPerDay} Commons posts per day`,
        `${BOARDLY_PLANS.plus.limits.chatMessagesPerDay} Chat messages per day`,
        'Ad-free experience & Plus Plan Seal',
      ],
    },
    max_monthly: {
      id: 'max_monthly',
      tier: 'max',
      slug: 'monthly',
      name: 'Boardly Max · Monthly',
      shortName: 'Max Monthly',
      duration_days: 30,
      price_pkr: maxMonthlyPkr,
      price_kobans: maxMonthlyKobans,
      ai_credits_per_day: cfg.max.aiCreditsPerDay,
      cadenceLabel: '/ month',
      description: BOARDLY_PLANS.max.tagline,
      badge: 'MAX CAPACITY',
      features: [
        `${cfg.max.aiCreditsPerDay} AI Mentor credits per day (${(cfg.max.aiCreditsPerDay * 30).toLocaleString()} / month)`,
        `${BOARDLY_PLANS.max.limits.practiceTestsPerDay} Practice Tests per day`,
        `${BOARDLY_PLANS.max.limits.grandLineMocksPerDay} Grand Line Mocks per day`,
        `${BOARDLY_PLANS.max.limits.commonsPostsPerDay} Commons posts per day`,
        `${BOARDLY_PLANS.max.limits.chatMessagesPerDay.toLocaleString()} Chat messages per day`,
        `${BOARDLY_PLANS.max.limits.pdfDownloadsPerHour} PDF downloads per hour`,
        'Priority AI models, Ad-free & Max Plan Seal',
      ],
    },
    max_annual: {
      id: 'max_annual',
      tier: 'max',
      slug: 'annual',
      name: 'Boardly Max · Annual',
      shortName: 'Max Annual',
      duration_days: 365,
      price_pkr: maxAnnualPkr,
      price_kobans: maxAnnualKobans,
      regular_price_pkr: maxAnnualRegularPkr,
      regular_price_kobans: maxAnnualRegularKobans,
      ai_credits_per_day: cfg.max.aiCreditsPerDay,
      cadenceLabel: '/ year',
      description: `365 days of Boardly Max (${savingsBadge} vs monthly).`,
      badge: `Max · ${savingsBadge}`,
      features: [
        `${cfg.max.aiCreditsPerDay} AI Mentor credits per day (${(cfg.max.aiCreditsPerDay * 30).toLocaleString()} / month)`,
        `${BOARDLY_PLANS.max.limits.practiceTestsPerDay} Practice Tests per day`,
        `${BOARDLY_PLANS.max.limits.grandLineMocksPerDay} Grand Line Mocks per day`,
        `${BOARDLY_PLANS.max.limits.commonsPostsPerDay} Commons posts per day`,
        `${BOARDLY_PLANS.max.limits.chatMessagesPerDay.toLocaleString()} Chat messages per day`,
        'Priority AI models, Ad-free & Max Plan Seal',
      ],
    },
  };
}

export const PLANS: PlansCatalog = buildPlansCatalog(DEFAULT_PLANS_CONFIG);

export const PLANS_LIST: readonly ProPlanConfig[] = [
  PLANS.pro_monthly,
  PLANS.pro_annual,
  PLANS.plus_monthly,
  PLANS.plus_annual,
  PLANS.max_monthly,
  PLANS.max_annual,
];

export interface PlanComparisonRow {
  feature: string;
  free: string;
  pro: string;
  plus: string;
  max: string;
}

export function buildPlanComparisonRows(
  rawConfig?: Partial<PlansConfigDoc> | null
): PlanComparisonRow[] {
  const cfg = normalizePlansConfig(rawConfig as Record<string, any> | null);
  return [
    {
      feature: 'AI Mentor Credits',
      free: `${cfg.free.aiCreditsPerDay} / day (${(cfg.free.aiCreditsPerDay * 30).toLocaleString()}/mo)`,
      pro: `${cfg.pro.aiCreditsPerDay} / day (${(cfg.pro.aiCreditsPerDay * 30).toLocaleString()}/mo)`,
      plus: `${cfg.plus.aiCreditsPerDay} / day (${(cfg.plus.aiCreditsPerDay * 30).toLocaleString()}/mo)`,
      max: `${cfg.max.aiCreditsPerDay} / day (${(cfg.max.aiCreditsPerDay * 30).toLocaleString()}/mo)`,
    },
    {
      feature: 'Daily Practice Tests',
      free: `${BOARDLY_PLANS.free.limits.practiceTestsPerDay} / day`,
      pro: `${BOARDLY_PLANS.pro.limits.practiceTestsPerDay} / day`,
      plus: `${BOARDLY_PLANS.plus.limits.practiceTestsPerDay} / day`,
      max: `${BOARDLY_PLANS.max.limits.practiceTestsPerDay} / day`,
    },
    {
      feature: 'Grand Line Mocks',
      free: `${BOARDLY_PLANS.free.limits.grandLineMocksPerDay} / day`,
      pro: `${BOARDLY_PLANS.pro.limits.grandLineMocksPerDay} / day`,
      plus: `${BOARDLY_PLANS.plus.limits.grandLineMocksPerDay} / day`,
      max: `${BOARDLY_PLANS.max.limits.grandLineMocksPerDay} / day`,
    },
    {
      feature: 'Commons Posts',
      free: `${BOARDLY_PLANS.free.limits.commonsPostsPerDay} / day`,
      pro: `${BOARDLY_PLANS.pro.limits.commonsPostsPerDay} / day`,
      plus: `${BOARDLY_PLANS.plus.limits.commonsPostsPerDay} / day`,
      max: `${BOARDLY_PLANS.max.limits.commonsPostsPerDay} / day`,
    },
    {
      feature: 'Chat Messages',
      free: `${BOARDLY_PLANS.free.limits.chatMessagesPerDay} / day`,
      pro: `${BOARDLY_PLANS.pro.limits.chatMessagesPerDay} / day`,
      plus: `${BOARDLY_PLANS.plus.limits.chatMessagesPerDay} / day`,
      max: `${BOARDLY_PLANS.max.limits.chatMessagesPerDay.toLocaleString()} / day`,
    },
    {
      feature: 'PDF Downloads',
      free: `${BOARDLY_PLANS.free.limits.pdfDownloadsPerHour} / hour`,
      pro: `${BOARDLY_PLANS.pro.limits.pdfDownloadsPerHour} / hour`,
      plus: `${BOARDLY_PLANS.plus.limits.pdfDownloadsPerHour} / hour`,
      max: `${BOARDLY_PLANS.max.limits.pdfDownloadsPerHour} / hour`,
    },
    {
      feature: 'Plan Seal',
      free: 'None',
      pro: 'Pro Seal',
      plus: 'Plus Seal',
      max: 'Max Seal',
    },
    {
      feature: 'Ad-free Experience',
      free: 'Ad-supported',
      pro: 'Ad-free',
      plus: 'Ad-free',
      max: 'Ad-free + Priority AI',
    },
  ];
}

export const PLAN_COMPARISON_ROWS: ReadonlyArray<PlanComparisonRow> =
  buildPlanComparisonRows(DEFAULT_PLANS_CONFIG);

export const PRO_HIGHLIGHT_BULLETS: ReadonlyArray<{
  title: string;
  description: string;
}> = [
  {
    title: 'High-Capacity Daily Mock Tests',
    description: 'Scale from 15 to 100 timed MDCAT, NUST NET, FAST, ECAT & FSc tests every day.',
  },
  {
    title: 'Up to 300 Daily AI Mentor Credits',
    description: 'Get instant KaTeX formula walkthroughs and trap analysis from Boardly AI Mentors.',
  },
  {
    title: 'Pay with Kobans or PKR',
    description: 'Redeem earned Kobans (10 Kobans = PKR 1) instantly or pay via JazzCash / Opay.',
  },
  {
    title: 'Official Plan Seal & Ad-Free Focus',
    description: 'Display your Pro, Plus, or Max Plan Seal across Boardly with zero distractions.',
  },
];

export function buildPlanFaqItems(rawConfig?: Partial<PlansConfigDoc> | null): ReadonlyArray<{
  question: string;
  answer: string;
}> {
  const catalog = buildPlansCatalog(rawConfig);
  return [
    {
      question: 'How do I pay for Pro, Plus, or Max?',
      answer: `You can redeem your Koban wallet instantly (${catalog.pro_monthly.price_kobans.toLocaleString()} Kobans for Pro Monthly, ${catalog.plus_monthly.price_kobans.toLocaleString()} for Plus Monthly, or ${catalog.max_monthly.price_kobans.toLocaleString()} for Max Monthly), or transfer via JazzCash / Opay and submit your Transaction ID (TID).`,
    },
    {
      question: 'What happens if I upgrade to a higher tier?',
      answer:
        'Your higher tier activates immediately upon Koban redemption or payment approval. Your new pass starts from today for the exact number of days purchased (30 monthly or 365 annual).',
    },
    {
      question: 'When does my plan activate & what is the refund policy?',
      answer:
        'Koban redemptions activate instantly. Manual JazzCash/Opay transfers are verified within 24 hours. All Pro, Plus, and Max purchases are final and non-refundable once submitted or activated.',
    },
    {
      question: 'What happens when my paid plan expires?',
      answer:
        'Your account returns smoothly to the Free tier while keeping all your test history, streaks, bookmarks, and Koban balance intact. Renewing the same active tier adds the new days onto your current expiry date.',
    },
  ];
}

export const PRO_FAQ_ITEMS = buildPlanFaqItems(DEFAULT_PLANS_CONFIG);

export function getProPlanById(
  rawId?: string | null,
  rawConfig?: Partial<PlansConfigDoc> | null
): ProPlanConfig {
  const catalog = rawConfig ? buildPlansCatalog(rawConfig) : PLANS;
  const clean = String(rawId || '')
    .trim()
    .toLowerCase();

  const isMaxId = clean.startsWith('max') || clean === 'boardly_max';
  const isPlusId = clean.startsWith('plus') || clean === 'boardly_plus';
  const isAnnualId =
    clean.includes('annual') || clean.includes('year') || clean === '365';

  if (isMaxId) {
    return isAnnualId ? catalog.max_annual : catalog.max_monthly;
  }
  if (isPlusId) {
    return isAnnualId ? catalog.plus_annual : catalog.plus_monthly;
  }
  return isAnnualId ? catalog.pro_annual : catalog.pro_monthly;
}

export const getPlanById = getProPlanById;

export function parseExpiryMillis(expiryRaw: unknown): number | null {
  return parsePlanExpiryMs(expiryRaw);
}

export function formatProExpiryDate(msOrDate: number | Date): string {
  const date = typeof msOrDate === 'number' ? new Date(msOrDate) : msOrDate;
  if (Number.isNaN(date.getTime())) return 'N/A';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatProDateTime(msOrDate: number | Date): string {
  const date = typeof msOrDate === 'number' ? new Date(msOrDate) : msOrDate;
  if (Number.isNaN(date.getTime())) return 'N/A';
  return (
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(date) + ' PKT'
  );
}

export function formatProTimeLeft(expiryMs: number, nowMs: number = Date.now()): string {
  const diffMs = Math.max(0, expiryMs - nowMs);
  if (diffMs <= 0) return 'Expired';
  const totalHours = Math.floor(diffMs / (60 * 60 * 1000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const minutes = Math.max(1, Math.floor((diffMs % (60 * 60 * 1000)) / (60 * 1000)));

  if (days >= 1) {
    if (hours > 0) {
      return `${days} ${days === 1 ? 'day' : 'days'}, ${hours} ${hours === 1 ? 'hour' : 'hours'} left`;
    }
    return `${days} ${days === 1 ? 'day' : 'days'} left`;
  }
  if (totalHours >= 1) {
    return `${totalHours} ${totalHours === 1 ? 'hour' : 'hours'}, ${minutes} min left`;
  }
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left`;
}

export type UnifiedPlanState = 'none' | 'pending' | 'active';

export interface PendingProPaymentInfo {
  id: string;
  planId: PaidPlanId;
  planTier: PaidPlanTier;
  billing: 'monthly' | 'annual';
  planName: string;
  amountPkr: number;
  method: string;
  tid: string;
  submittedAtMs: number | null;
  submittedFormatted: string;
}

export interface UnifiedPlanStatusResult {
  state: UnifiedPlanState;
  planTier: PlanTier;
  isPro: boolean;
  isPlus: boolean;
  isMax: boolean;
  isPaid: boolean;
  isPersonalPro: boolean;
  isPersonalPlus: boolean;
  isPersonalMax: boolean;
  isSuperAdmin: boolean;
  isCrewPro: boolean;
  isCrewPlus: boolean;
  crewPlanTier: PlanTier;
  planId: PaidPlanId | null;
  planName: string;
  startMs: number | null;
  startFormatted: string | null;
  expiryMs: number | null;
  expiryFormatted: string | null;
  expiryDateTimeFormatted: string | null;
  daysLeft: number;
  timeLeftLabel: string | null;
  pendingRequest: PendingProPaymentInfo | null;
  canStartPurchase: boolean;
  canUpgradeToPlus: boolean;
  canUpgradeToMax: boolean;
  canRenewPlus: boolean;
  proToPlusCreditDays: number;
  blockReason: string | null;
}

export function evaluatePlanPurchaseEligibility(
  status: UnifiedPlanStatusResult,
  targetPlanId: PaidPlanId | string,
  _config?: Partial<PlansConfigDoc> | null
): {
  allowed: boolean;
  reason: string | null;
  isUpgradeFromProToPlus: boolean;
  isPlusRenewal: boolean;
  extraPlusDays: number;
} {
  const targetTier = getPlanTierFromPlanId(targetPlanId);

  if (status.isSuperAdmin) {
    return {
      allowed: false,
      reason: 'Your administrator account already has Boardly Max access.',
      isUpgradeFromProToPlus: false,
      isPlusRenewal: false,
      extraPlusDays: 0,
    };
  }

  if (status.state === 'pending' && status.pendingRequest) {
    return {
      allowed: false,
      reason:
        'Your payment is being verified. This usually takes up to 24 hours. You cannot start another purchase while your payment is awaiting verification.',
      isUpgradeFromProToPlus: false,
      isPlusRenewal: false,
      extraPlusDays: 0,
    };
  }

  if (status.isPersonalMax) {
    if (targetTier !== 'max') {
      return {
        allowed: false,
        reason: MAX_ALREADY_INCLUDES_LOWER_MSG,
        isUpgradeFromProToPlus: false,
        isPlusRenewal: false,
        extraPlusDays: 0,
      };
    }
    return {
      allowed: true,
      reason: null,
      isUpgradeFromProToPlus: false,
      isPlusRenewal: true,
      extraPlusDays: 0,
    };
  }

  if (status.isPersonalPlus) {
    if (targetTier === 'pro') {
      return {
        allowed: false,
        reason: PLUS_ALREADY_INCLUDES_PRO_MSG,
        isUpgradeFromProToPlus: false,
        isPlusRenewal: false,
        extraPlusDays: 0,
      };
    }
    return {
      allowed: true,
      reason: null,
      isUpgradeFromProToPlus: targetTier === 'max',
      isPlusRenewal: targetTier === 'plus',
      extraPlusDays: 0,
    };
  }

  if (status.isPersonalPro) {
    if (targetTier === 'plus' || targetTier === 'max') {
      return {
        allowed: true,
        reason: null,
        isUpgradeFromProToPlus: true,
        isPlusRenewal: false,
        extraPlusDays: 0,
      };
    }
    return {
      allowed: true,
      reason: null,
      isUpgradeFromProToPlus: false,
      isPlusRenewal: true,
      extraPlusDays: 0,
    };
  }

  if (!status.canStartPurchase) {
    return {
      allowed: false,
      reason: status.blockReason || 'Please sign in to a registered account to purchase a plan.',
      isUpgradeFromProToPlus: false,
      isPlusRenewal: false,
      extraPlusDays: 0,
    };
  }

  return {
    allowed: true,
    reason: null,
    isUpgradeFromProToPlus: false,
    isPlusRenewal: false,
    extraPlusDays: 0,
  };
}

export function resolveUnifiedPlanStatus(input: {
  uid?: string | null;
  email?: string | null;
  role?: string | null;
  isGuest?: boolean;
  plan?: string | null;
  planTier?: string | null;
  isPro?: boolean | null;
  isPlus?: boolean | null;
  isMax?: boolean | null;
  isPremium?: boolean | null;
  proPlanId?: string | null;
  plusPlanId?: string | null;
  maxPlanId?: string | null;
  planStartedAt?: unknown;
  updatedAt?: unknown;
  proUntil?: unknown;
  plusUntil?: unknown;
  maxUntil?: unknown;
  planExpiresAt?: unknown;
  premiumExpiresAt?: unknown;
  pendingRequests?: Array<Record<string, any>> | null;
  isCrewPro?: boolean;
  isCrewPlus?: boolean;
  crewPlanTier?: PlanTier;
  crewName?: string | null;
  isSuperAdmin?: boolean;
  isExaminer?: boolean | null;
  isCaptain?: boolean | null;
  captainStatus?: string | null;
  plansConfig?: Partial<PlansConfigDoc> | null;
  nowMs?: number;
}): UnifiedPlanStatusResult {
  const nowMs =
    typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const isGuest = Boolean(input.isGuest || (input.uid && String(input.uid).startsWith('guest_')));
  const isSuperAdmin = Boolean(input.isSuperAdmin === true);
  const cfg = normalizePlansConfig(input.plansConfig as Record<string, any> | null);
  const catalog = buildPlansCatalog(cfg);

  const expCandidates = [
    parseExpiryMillis(input.maxUntil),
    parseExpiryMillis(input.plusUntil),
    parseExpiryMillis(input.planExpiresAt),
    parseExpiryMillis(input.premiumExpiresAt),
    parseExpiryMillis(input.proUntil),
  ].filter((v): v is number => v !== null);
  const expiryMs = expCandidates.length > 0 ? Math.max(...expCandidates) : null;
  const hasFutureExpiry = expiryMs !== null && expiryMs > nowMs;

  const isExaminerAccount =
    !isGuest &&
    isExaminerUser({
      role: input.role,
      isExaminer: input.isExaminer,
      isCaptain: input.isCaptain,
      captainStatus: input.captainStatus,
    });

  const personalPlanTier: PlanTier = isGuest
    ? 'free'
    : getPlan(
        {
          uid: input.uid,
          email: input.email,
          role: isExaminerAccount ? 'captain' : 'student',
          isExaminer: isExaminerAccount,
          isCaptain: isExaminerAccount,
          captainStatus: input.captainStatus,
          isGuest,
          isSuperAdmin: false,
          isSuperAdminClaim: false,
          plan: input.plan,
          planTier: input.planTier,
          isPro: input.isPro,
          isPlus: input.isPlus,
          isMax: input.isMax,
          isPremium: input.isPremium,
          proPlanId: input.proPlanId,
          plusPlanId: input.plusPlanId,
          maxPlanId: input.maxPlanId,
          proUntil: input.proUntil,
          plusUntil: input.plusUntil,
          maxUntil: input.maxUntil,
          planExpiresAt: input.planExpiresAt,
          premiumExpiresAt: input.premiumExpiresAt,
        },
        nowMs
      );

  const rawPlanId = String(input.maxPlanId || input.plusPlanId || input.proPlanId || input.plan || '')
    .trim()
    .toLowerCase();
  const durationHintDays =
    hasFutureExpiry && expiryMs ? Math.ceil((expiryMs - nowMs) / (24 * 60 * 60 * 1000)) : 0;
  const isAnnual = rawPlanId.includes('annual') || rawPlanId.includes('year') || durationHintDays > 45;

  const resolvedPlanConfig =
    personalPlanTier === 'max'
      ? isAnnual
        ? catalog.max_annual
        : catalog.max_monthly
      : personalPlanTier === 'plus'
        ? isAnnual
          ? catalog.plus_annual
          : catalog.plus_monthly
        : isAnnual
          ? catalog.pro_annual
          : catalog.pro_monthly;

  const startRaw = parseExpiryMillis(input.planStartedAt ?? input.updatedAt);
  const estimatedStartMs =
    startRaw ??
    (hasFutureExpiry && expiryMs
      ? expiryMs - resolvedPlanConfig.duration_days * 24 * 60 * 60 * 1000
      : null);

  const rawReqs = Array.isArray(input.pendingRequests) ? input.pendingRequests : [];
  const pendingDoc = rawReqs.find((r) => {
    if (!r || typeof r !== 'object') return false;
    const st = String(r.status || '').trim().toLowerCase();
    const pl = String(r.plan || '').trim().toLowerCase();
    return st === 'pending' && pl !== 'large_crew' && !r.crewId;
  });

  let pendingInfo: PendingProPaymentInfo | null = null;
  if (!isGuest && pendingDoc) {
    const pConfig = getProPlanById(pendingDoc.plan || pendingDoc.planId, cfg);
    const submittedMs = parseExpiryMillis(
      pendingDoc.createdAt ?? pendingDoc.submittedAt ?? pendingDoc.timestamp
    );
    const submittedFormatted = submittedMs ? formatProDateTime(submittedMs) : 'Recently submitted';
    pendingInfo = {
      id: String(pendingDoc.id || ''),
      planId: pConfig.id,
      planTier: getPlanTierFromPlanId(pConfig.id),
      billing: getBillingFromPlanId(pConfig.id),
      planName: String(pendingDoc.planName || pConfig.name),
      amountPkr: Number(pendingDoc.amount_pkr ?? pendingDoc.amount ?? pConfig.price_pkr),
      method: String(pendingDoc.method || 'jazzcash'),
      tid: String(pendingDoc.TID || pendingDoc.transactionId || ''),
      submittedAtMs: submittedMs,
      submittedFormatted,
    };
  }

  // 1. Admin / SuperAdmin -> always Max tier
  if (!isGuest && isSuperAdmin) {
    return {
      state: 'active',
      planTier: 'max',
      isPro: true,
      isPlus: true,
      isMax: true,
      isPaid: true,
      isPersonalPro: true,
      isPersonalPlus: true,
      isPersonalMax: true,
      isSuperAdmin: true,
      isCrewPro: false,
      isCrewPlus: false,
      crewPlanTier: 'free',
      planId: 'max_annual',
      planName: 'Boardly Max · Administrator',
      startMs: null,
      startFormatted: null,
      expiryMs: null,
      expiryFormatted: 'Active (Administrator)',
      expiryDateTimeFormatted: 'Active (Administrator)',
      daysLeft: 365,
      timeLeftLabel: 'Administrator Max tier access',
      pendingRequest: null,
      canStartPurchase: false,
      canUpgradeToPlus: false,
      canUpgradeToMax: false,
      canRenewPlus: false,
      proToPlusCreditDays: 0,
      blockReason: 'Your administrator account already has active Boardly Max access.',
    };
  }

  // 2. Personal active Max, Plus, or Pro
  if (!isGuest && planRank(personalPlanTier) >= 1) {
    const isPersonalMax = personalPlanTier === 'max';
    const isPersonalPlus = personalPlanTier === 'plus' || personalPlanTier === 'max';
    const daysLeft =
      hasFutureExpiry && expiryMs !== null
        ? getPktCalendarDaysLeft(expiryMs, nowMs)
        : resolvedPlanConfig.duration_days;
    const isExaminerProIncluded = isExaminerAccount && personalPlanTier === 'pro' && !hasFutureExpiry;
    const expiryFormatted =
      hasFutureExpiry && expiryMs !== null
        ? formatProExpiryDate(expiryMs)
        : isExaminerProIncluded
          ? 'Active (Boardly Examiner)'
          : 'Active (No expiry date set)';
    const expiryDateTimeFormatted =
      hasFutureExpiry && expiryMs !== null
        ? formatProDateTime(expiryMs)
        : isExaminerProIncluded
          ? 'Active (Boardly Examiner)'
          : 'Active (No expiry date set)';
    const timeLeftLabel =
      hasFutureExpiry && expiryMs !== null
        ? formatProTimeLeft(expiryMs, nowMs)
        : isPersonalMax
          ? 'Active Boardly Max membership'
          : isPersonalPlus
            ? 'Active Boardly Plus membership'
            : isExaminerProIncluded
              ? 'Included with Boardly Examiner role'
              : 'Active Boardly Pro membership';

    return {
      state: pendingInfo ? 'pending' : 'active',
      planTier: personalPlanTier,
      isPro: true,
      isPlus: isPersonalPlus,
      isMax: isPersonalMax,
      isPaid: true,
      isPersonalPro: true,
      isPersonalPlus,
      isPersonalMax,
      isSuperAdmin: false,
      isCrewPro: false,
      isCrewPlus: false,
      crewPlanTier: 'free',
      planId: resolvedPlanConfig.id,
      planName: isExaminerProIncluded ? 'Boardly Pro · Examiner' : resolvedPlanConfig.name,
      startMs: estimatedStartMs,
      startFormatted: estimatedStartMs ? formatProExpiryDate(estimatedStartMs) : null,
      expiryMs: hasFutureExpiry ? expiryMs : null,
      expiryFormatted,
      expiryDateTimeFormatted,
      daysLeft,
      timeLeftLabel,
      pendingRequest: pendingInfo,
      canStartPurchase: !pendingInfo,
      canUpgradeToPlus: !pendingInfo && personalPlanTier === 'pro',
      canUpgradeToMax: !pendingInfo && personalPlanTier !== 'max',
      canRenewPlus: !pendingInfo && isPersonalPlus,
      proToPlusCreditDays: 0,
      blockReason: pendingInfo
        ? 'Your payment is being verified. This usually takes up to 24 hours.'
        : isPersonalMax
          ? MAX_ALREADY_INCLUDES_LOWER_MSG
          : isPersonalPlus
            ? PLUS_ALREADY_INCLUDES_PRO_MSG
            : null,
    };
  }

  // 3. Pending payment verification (for Free user)
  if (!isGuest && pendingInfo) {
    return {
      state: 'pending',
      planTier: 'free',
      isPro: false,
      isPlus: false,
      isMax: false,
      isPaid: false,
      isPersonalPro: false,
      isPersonalPlus: false,
      isPersonalMax: false,
      isSuperAdmin: false,
      isCrewPro: false,
      isCrewPlus: false,
      crewPlanTier: 'free',
      planId: pendingInfo.planId,
      planName: pendingInfo.planName,
      startMs: null,
      startFormatted: null,
      expiryMs: null,
      expiryFormatted: null,
      expiryDateTimeFormatted: null,
      daysLeft: 0,
      timeLeftLabel: null,
      pendingRequest: pendingInfo,
      canStartPurchase: false,
      canUpgradeToPlus: false,
      canUpgradeToMax: false,
      canRenewPlus: false,
      proToPlusCreditDays: 0,
      blockReason:
        'Your payment is being verified. This usually takes up to 24 hours. You cannot start another purchase while your payment is awaiting verification.',
    };
  }

  // 4. Free
  return {
    state: 'none',
    planTier: 'free',
    isPro: false,
    isPlus: false,
    isMax: false,
    isPaid: false,
    isPersonalPro: false,
    isPersonalPlus: false,
    isPersonalMax: false,
    isSuperAdmin: false,
    isCrewPro: false,
    isCrewPlus: false,
    crewPlanTier: 'free',
    planId: null,
    planName: catalog.free.name,
    startMs: null,
    startFormatted: null,
    expiryMs: expiryMs && expiryMs <= nowMs ? expiryMs : null,
    expiryFormatted: expiryMs && expiryMs <= nowMs ? formatProExpiryDate(expiryMs) : null,
    expiryDateTimeFormatted: expiryMs && expiryMs <= nowMs ? formatProDateTime(expiryMs) : null,
    daysLeft: 0,
    timeLeftLabel: null,
    pendingRequest: null,
    canStartPurchase: !isGuest,
    canUpgradeToPlus: !isGuest,
    canUpgradeToMax: !isGuest,
    canRenewPlus: false,
    proToPlusCreditDays: 0,
    blockReason: isGuest ? 'Create a registered account to upgrade to Pro, Plus, or Max.' : null,
  };
}

export function computeExtendedProExpiry(
  currentExpiryRaw: unknown,
  durationDays: number,
  nowMs: number = Date.now(),
  _extraCreditDays: number = 0,
  startFromNowForUpgrade: boolean = false
): {
  currentExpiryMs: number | null;
  previousExpiryMs: number | null;
  isCurrentlyActive: boolean;
  wasAlreadyActive: boolean;
  extraCreditDays: number;
  newExpiryMs: number;
  newExpiryDate: Date;
  currentExpiryFormatted: string | null;
  previousExpiryLabel: string | null;
  newExpiryFormatted: string;
  newExpiryLabel: string;
  daysRemainingAfter: number;
} {
  const calc = calculatePlanExpiryPkt({
    currentTier: startFromNowForUpgrade ? 'pro' : 'plus',
    targetTier: 'plus',
    currentExpiryRaw: startFromNowForUpgrade ? null : currentExpiryRaw,
    purchasedDays: durationDays,
    nowMs,
  });

  return {
    currentExpiryMs: calc.currentExpiryMs,
    previousExpiryMs: calc.previousExpiryMs,
    isCurrentlyActive: calc.isCurrentlyActive,
    wasAlreadyActive: calc.wasAlreadyActive,
    extraCreditDays: 0,
    newExpiryMs: calc.newExpiryMs,
    newExpiryDate: calc.newExpiryDate,
    currentExpiryFormatted: calc.currentExpiryFormatted,
    previousExpiryLabel: calc.previousExpiryLabel,
    newExpiryFormatted: calc.newExpiryFormatted,
    newExpiryLabel: calc.newExpiryLabel,
    daysRemainingAfter: calc.daysRemainingAfter,
  };
}

export interface ProStatusSummary {
  isActive: boolean;
  planTier: PlanTier;
  isPro: boolean;
  isPlus: boolean;
  isMax: boolean;
  isPaid: boolean;
  isPersonalPro: boolean;
  isPersonalPlus: boolean;
  isPersonalMax: boolean;
  isSuperAdmin: boolean;
  isCrewPro: boolean;
  isCrewPlus: boolean;
  crewName?: string;
  expiryMs: number | null;
  expiryFormatted: string | null;
  expiryDateLabel: string | null;
  daysLeft: number;
  timeLeftLabel: string | null;
  isExpiringSoon: boolean;
  statusText: string | null;
  statusBannerText: string;
}

export function getProStatusSummary(
  inputOrRawExpiry: unknown,
  nowMs: number = Date.now()
): ProStatusSummary {
  const isConfigObj =
    Boolean(inputOrRawExpiry) &&
    typeof inputOrRawExpiry === 'object' &&
    !(inputOrRawExpiry instanceof Date) &&
    typeof (inputOrRawExpiry as any).toMillis !== 'function' &&
    typeof (inputOrRawExpiry as any).seconds !== 'number' &&
    typeof (inputOrRawExpiry as any)._seconds !== 'number' &&
    typeof (inputOrRawExpiry as any).timestampValue !== 'string' &&
    ('planExpiresAt' in (inputOrRawExpiry as Record<string, any>) ||
      'premiumExpiresAt' in (inputOrRawExpiry as Record<string, any>) ||
      'plusUntil' in (inputOrRawExpiry as Record<string, any>) ||
      'maxUntil' in (inputOrRawExpiry as Record<string, any>) ||
      'proUntil' in (inputOrRawExpiry as Record<string, any>) ||
      'isPro' in (inputOrRawExpiry as Record<string, any>) ||
      'isPlus' in (inputOrRawExpiry as Record<string, any>) ||
      'isMax' in (inputOrRawExpiry as Record<string, any>) ||
      'plan' in (inputOrRawExpiry as Record<string, any>) ||
      'isPremium' in (inputOrRawExpiry as Record<string, any>) ||
      'source' in (inputOrRawExpiry as Record<string, any>));

  const inputObj = isConfigObj ? (inputOrRawExpiry as Record<string, any>) : {};
  const rawExpiry = isConfigObj
    ? inputObj.maxUntil ?? inputObj.plusUntil ?? inputObj.planExpiresAt ?? inputObj.premiumExpiresAt ?? inputObj.proUntil
    : inputOrRawExpiry;

  const unified = resolveUnifiedPlanStatus({
    uid: inputObj.uid,
    email: inputObj.email,
    role: inputObj.role,
    plan: inputObj.plan,
    planTier: inputObj.planTier,
    isPro: inputObj.isPro,
    isPlus: inputObj.isPlus,
    isMax: inputObj.isMax,
    isPremium: inputObj.isPremium,
    proPlanId: inputObj.proPlanId,
    plusPlanId: inputObj.plusPlanId,
    maxPlanId: inputObj.maxPlanId,
    maxUntil: isConfigObj ? inputObj.maxUntil : undefined,
    plusUntil: isConfigObj ? inputObj.plusUntil : undefined,
    proUntil: isConfigObj ? inputObj.proUntil : undefined,
    planExpiresAt: rawExpiry,
    premiumExpiresAt: isConfigObj ? inputObj.premiumExpiresAt : rawExpiry,
    isSuperAdmin: Boolean(inputObj.isSuperAdmin || inputObj.source === 'superadmin'),
    nowMs,
  });

  const hasFutureExpiry = unified.expiryMs !== null && unified.expiryMs > nowMs;
  const isExpiringSoon = Boolean(hasFutureExpiry && unified.daysLeft <= 3);
  const tierLabel = unified.isMax ? 'Max' : unified.isPlus ? 'Plus' : 'Pro';

  const statusText =
    hasFutureExpiry && unified.expiryFormatted
      ? `${tierLabel} active until ${unified.expiryFormatted} (${unified.timeLeftLabel})`
      : null;

  let statusBannerText = `Free · ${BOARDLY_PLANS.free.limits.practiceTestsPerDay} practice tests & ${BOARDLY_PLANS.free.limits.aiCreditsPerDay} AI credits / day`;
  if (unified.isSuperAdmin) {
    statusBannerText = 'Administrator · Boardly Max tier active';
  } else if (statusText) {
    statusBannerText = statusText;
  } else if (unified.isPersonalMax) {
    statusBannerText = `Boardly Max active · ${BOARDLY_PLANS.max.limits.practiceTestsPerDay} tests & ${BOARDLY_PLANS.max.limits.aiCreditsPerDay} AI credits / day`;
  } else if (unified.isPersonalPlus) {
    statusBannerText = `Boardly Plus active · ${BOARDLY_PLANS.plus.limits.practiceTestsPerDay} tests & ${BOARDLY_PLANS.plus.limits.aiCreditsPerDay} AI credits / day`;
  } else if (unified.isPersonalPro) {
    statusBannerText = `Boardly Pro active · ${BOARDLY_PLANS.pro.limits.practiceTestsPerDay} tests & ${BOARDLY_PLANS.pro.limits.aiCreditsPerDay} AI credits / day`;
  }

  return {
    isActive: unified.state === 'active',
    planTier: unified.planTier,
    isPro: unified.isPro,
    isPlus: unified.isPlus,
    isMax: unified.isMax,
    isPaid: unified.isPaid,
    isPersonalPro: unified.isPersonalPro,
    isPersonalPlus: unified.isPersonalPlus,
    isPersonalMax: unified.isPersonalMax,
    isSuperAdmin: unified.isSuperAdmin,
    isCrewPro: false,
    isCrewPlus: false,
    expiryMs: unified.expiryMs,
    expiryFormatted: unified.expiryFormatted,
    expiryDateLabel: unified.expiryFormatted,
    daysLeft: unified.daysLeft,
    timeLeftLabel: unified.timeLeftLabel,
    isExpiringSoon,
    statusText,
    statusBannerText,
  };
}

/**
 * Single Source of Truth for Boardly Plan Tiers (Free < Pro < Plus < Max)
 *
 * Shared across:
 * - React client (student app, billing, Kobans, Settings, Commons, AI Mentors)
 * - Admin panel (users, payments, Kobans, plans, overview, announcements)
 * - Server & Cloudflare Pages Functions / Workers
 *
 * Zero DOM / browser / Firebase SDK dependencies so it bundles cleanly in every runtime.
 */

export type PlanTier = 'free' | 'pro' | 'plus' | 'max';
export type PaidPlanTier = 'pro' | 'plus' | 'max';
export type PaidPlanId =
  | 'pro_monthly'
  | 'pro_annual'
  | 'plus_monthly'
  | 'plus_annual'
  | 'max_monthly'
  | 'max_annual';
export type PlanBillingPeriod = 'monthly' | 'annual';

export const KOBANS_PER_PKR = 10;
export const PLUS_ALREADY_INCLUDES_PRO_MSG = 'You already have Pro, which includes Plus.';
export const MAX_ALREADY_INCLUDES_LOWER_MSG = 'You already have Boardly Max, our highest tier.';

export const DEFAULT_ANNUAL_MONTHS_BILLED = 10; // 2 months free on annual plans
export const DEFAULT_ANNUAL_DISCOUNT_PERCENT = 17; // Save 2 months (~16.67% off 12x monthly)
export const CURRENT_PRICING_VERSION = 2;

export interface PlanLimitsSpec {
  aiCreditsPerMonth: number;
  /** Derived daily equivalent retained for backward compatibility with legacy daily callers. */
  aiCreditsPerDay: number;
  testsPerDay: number;
  /** Alias for testsPerDay retained for backward compatibility. */
  practiceTestsPerDay: number;
  /** Alias for testsPerDay retained for backward compatibility. */
  grandLineMocksPerDay: number;
  commonsPostsPerDay: number;
  chatMessagesPerDay: number;
  pdfDownloadsPerHour: number;
  historyDays: number;
  historyLabel: string;
  savedQuestionsLimit: number;
  downloadableFormulaSheets: boolean;
  studyPlanLabel: string | null;
  supportLabel: string;
  adFree: boolean;
  aiThinkingDepth: 'Quick & Balanced' | 'Deep Thinking' | 'Deep & Max Thinking' | 'Priority Deep & Max';
}

export interface BoardlyPlanSpec {
  tier: PlanTier;
  name: string;
  shortName: string;
  tagline: string;
  description: string;
  ctaLabel: string;
  tag?: string;
  pricePkrMonthly: number;
  pricePkrAnnual: number;
  priceKobansMonthly: number;
  priceKobansAnnual: number;
  limits: PlanLimitsSpec;
  highlights: string[];
  excluded?: string[];
}

export const BOARDLY_PLANS: Record<PlanTier, BoardlyPlanSpec> = {
  free: {
    tier: 'free',
    name: 'Free',
    shortName: 'Free',
    tagline: 'Starter access',
    description: 'Try Boardly, no card required',
    ctaLabel: 'Start for Free',
    pricePkrMonthly: 0,
    pricePkrAnnual: 0,
    priceKobansMonthly: 0,
    priceKobansAnnual: 0,
    limits: {
      aiCreditsPerMonth: 30,
      aiCreditsPerDay: 1,
      testsPerDay: 10,
      practiceTestsPerDay: 10,
      grandLineMocksPerDay: 10,
      commonsPostsPerDay: 3,
      chatMessagesPerDay: 50,
      pdfDownloadsPerHour: 0,
      historyDays: 7,
      historyLabel: '7 days',
      savedQuestionsLimit: 0,
      downloadableFormulaSheets: false,
      studyPlanLabel: null,
      supportLabel: 'Community support',
      adFree: false,
      aiThinkingDepth: 'Quick & Balanced',
    },
    highlights: [
      '30 AI credits a month',
      '10 tests a day',
      'Core chapters of every subject',
      '3 posts and 50 chat messages a day',
      'Your last 7 days of history',
      'Notes and formula sheets to read online',
      'Community support',
    ],
    excluded: ['No PDF downloads', 'Contains ads'],
  },
  pro: {
    tier: 'pro',
    // Display brand only: the established ID, rank, billing and limits stay on 'pro'.
    name: 'Boardly Plus',
    shortName: 'Plus',
    tagline: 'Serious prep',
    description: 'Everything open, every chapter',
    ctaLabel: 'Get Plus',
    pricePkrMonthly: 999,
    pricePkrAnnual: 9999,
    priceKobansMonthly: 999 * KOBANS_PER_PKR,
    priceKobansAnnual: 9999 * KOBANS_PER_PKR,
    limits: {
      aiCreditsPerMonth: 300,
      aiCreditsPerDay: 10,
      testsPerDay: 30,
      practiceTestsPerDay: 30,
      grandLineMocksPerDay: 30,
      commonsPostsPerDay: 10,
      chatMessagesPerDay: 200,
      pdfDownloadsPerHour: 2,
      historyDays: 30,
      historyLabel: '30 days',
      savedQuestionsLimit: 0,
      downloadableFormulaSheets: false,
      studyPlanLabel: 'A weekly study plan',
      supportLabel: 'Standard support',
      adFree: true,
      aiThinkingDepth: 'Deep Thinking',
    },
    highlights: [
      '300 AI credits a month',
      '30 tests a day',
      'Every chapter of every subject',
      '10 posts and 200 chat messages a day',
      '2 PDF downloads an hour',
      'Your last 30 days of history',
      'A weekly study plan',
      'Notes and formula sheets to read online',
      'Ad-free experience',
      'Plus seal next to your name',
      'Standard support',
    ],
  },
  plus: {
    tier: 'plus',
    name: 'Boardly Pro',
    shortName: 'Pro',
    tagline: 'Faster progress',
    description: 'More practice, smarter review',
    ctaLabel: 'Get Pro',
    tag: 'Best value',
    pricePkrMonthly: 1499,
    pricePkrAnnual: 14999,
    priceKobansMonthly: 1499 * KOBANS_PER_PKR,
    priceKobansAnnual: 14999 * KOBANS_PER_PKR,
    limits: {
      aiCreditsPerMonth: 800,
      aiCreditsPerDay: 27,
      testsPerDay: 60,
      practiceTestsPerDay: 60,
      grandLineMocksPerDay: 60,
      commonsPostsPerDay: 25,
      chatMessagesPerDay: 500,
      pdfDownloadsPerHour: 5,
      historyDays: 90,
      historyLabel: '90 days',
      savedQuestionsLimit: 200,
      downloadableFormulaSheets: true,
      studyPlanLabel: 'A study plan built from your results',
      supportLabel: 'Priority support',
      adFree: true,
      aiThinkingDepth: 'Deep & Max Thinking',
    },
    highlights: [
      '800 AI credits a month',
      '60 tests a day',
      'Every chapter of every subject',
      'Topic Mastery: chapter practice and worked solutions',
      '25 posts and 500 chat messages a day',
      '5 PDF downloads an hour',
      'Your last 90 days of history',
      'A study plan built from your results',
      'Mistake review, 200 saved questions',
      'Downloadable formula sheets',
      'Ad-free experience',
      'Pro seal next to your name',
      'Priority support',
    ],
  },
  max: {
    tier: 'max',
    name: 'Boardly Max',
    shortName: 'Max',
    tagline: 'Maximum edge',
    description: 'For the last stretch before your exam',
    ctaLabel: 'Get Max',
    pricePkrMonthly: 1999,
    pricePkrAnnual: 19999,
    priceKobansMonthly: 1999 * KOBANS_PER_PKR,
    priceKobansAnnual: 19999 * KOBANS_PER_PKR,
    limits: {
      aiCreditsPerMonth: 2000,
      aiCreditsPerDay: 67,
      testsPerDay: 120,
      practiceTestsPerDay: 120,
      grandLineMocksPerDay: 120,
      commonsPostsPerDay: 50,
      chatMessagesPerDay: 1000,
      pdfDownloadsPerHour: 10,
      historyDays: 365,
      historyLabel: '12 months',
      savedQuestionsLimit: 500,
      downloadableFormulaSheets: true,
      studyPlanLabel: 'A study plan updated after every test',
      supportLabel: 'Priority support, fastest replies',
      adFree: true,
      aiThinkingDepth: 'Priority Deep & Max',
    },
    highlights: [
      '2,000 AI credits a month',
      '120 tests a day',
      'Every chapter of every subject',
      'Topic Mastery: chapter practice and worked solutions',
      '50 posts and 1,000 chat messages a day',
      '10 PDF downloads an hour',
      'Your last 12 months of history',
      'A study plan updated after every test',
      'Mistake review, 500 saved questions',
      'Downloadable formula sheets',
      'Ad-free experience',
      'Max seal next to your name',
      'Priority support, fastest replies',
    ],
  },
};

export interface PlanTierPricingConfig {
  pricePkrMonthly: number;
  pricePkrAnnual: number;
  priceKobansMonthly: number;
  priceKobansAnnual: number;
  aiCreditsPerMonth: number;
  /** Derived daily equivalent kept for backward compatibility with legacy callers. */
  aiCreditsPerDay: number;
}

export interface PlansConfigDoc {
  free: {
    aiCreditsPerMonth: number;
    aiCreditsPerDay: number;
  };
  pro: PlanTierPricingConfig;
  plus: PlanTierPricingConfig;
  max: PlanTierPricingConfig;
  annualDiscountPercent: number; // default 17 (Save 2 months vs monthly)
  kobansPerPkr: number; // default 10
  pricingVersion?: number;
  aishaAnimationsEnabled?: boolean;
  updatedAt?: string | null;
  updatedBy?: string | null;
}

export const DEFAULT_PLANS_CONFIG: PlansConfigDoc = {
  free: {
    aiCreditsPerMonth: BOARDLY_PLANS.free.limits.aiCreditsPerMonth,
    aiCreditsPerDay: BOARDLY_PLANS.free.limits.aiCreditsPerDay,
  },
  pro: {
    pricePkrMonthly: BOARDLY_PLANS.pro.pricePkrMonthly,
    pricePkrAnnual: BOARDLY_PLANS.pro.pricePkrAnnual,
    priceKobansMonthly: BOARDLY_PLANS.pro.priceKobansMonthly,
    priceKobansAnnual: BOARDLY_PLANS.pro.priceKobansAnnual,
    aiCreditsPerMonth: BOARDLY_PLANS.pro.limits.aiCreditsPerMonth,
    aiCreditsPerDay: BOARDLY_PLANS.pro.limits.aiCreditsPerDay,
  },
  plus: {
    pricePkrMonthly: BOARDLY_PLANS.plus.pricePkrMonthly,
    pricePkrAnnual: BOARDLY_PLANS.plus.pricePkrAnnual,
    priceKobansMonthly: BOARDLY_PLANS.plus.priceKobansMonthly,
    priceKobansAnnual: BOARDLY_PLANS.plus.priceKobansAnnual,
    aiCreditsPerMonth: BOARDLY_PLANS.plus.limits.aiCreditsPerMonth,
    aiCreditsPerDay: BOARDLY_PLANS.plus.limits.aiCreditsPerDay,
  },
  max: {
    pricePkrMonthly: BOARDLY_PLANS.max.pricePkrMonthly,
    pricePkrAnnual: BOARDLY_PLANS.max.pricePkrAnnual,
    priceKobansMonthly: BOARDLY_PLANS.max.priceKobansMonthly,
    priceKobansAnnual: BOARDLY_PLANS.max.priceKobansAnnual,
    aiCreditsPerMonth: BOARDLY_PLANS.max.limits.aiCreditsPerMonth,
    aiCreditsPerDay: BOARDLY_PLANS.max.limits.aiCreditsPerDay,
  },
  annualDiscountPercent: DEFAULT_ANNUAL_DISCOUNT_PERCENT,
  kobansPerPkr: KOBANS_PER_PKR,
  pricingVersion: CURRENT_PRICING_VERSION,
  aishaAnimationsEnabled: true,
  updatedAt: null,
  updatedBy: null,
};

export interface PlanLikeUser {
  uid?: string | null;
  email?: string | null;
  role?: string | null;
  isGuest?: boolean | null;
  isSuperAdmin?: boolean | null;
  isSuperAdminClaim?: boolean | null;
  isAdmin?: boolean | null;
  isExaminer?: boolean | null;
  isCaptain?: boolean | null;
  captainStatus?: string | null;
  plan?: string | null;
  planTier?: string | null;
  tier?: string | null;
  isPro?: boolean | null;
  isPlus?: boolean | null;
  isMax?: boolean | null;
  isPremium?: boolean | null;
  proPlanId?: string | null;
  plusPlanId?: string | null;
  maxPlanId?: string | null;
  planId?: string | null;
  proUntil?: unknown;
  plusUntil?: unknown;
  maxUntil?: unknown;
  planExpiresAt?: unknown;
  premiumExpiresAt?: unknown;
  premiumSource?: string | null;
  effectivePlan?: string | null;
}

export interface CrewLikeMember {
  uid?: string | null;
  isPro?: boolean | null;
  isPlus?: boolean | null;
  isMax?: boolean | null;
  isPremium?: boolean | null;
  plan?: string | null;
  planTier?: string | null;
  proPlanId?: string | null;
  plusUntil?: unknown;
  proUntil?: unknown;
  planExpiresAt?: unknown;
  premiumExpiresAt?: unknown;
}

export interface CrewLikeDoc {
  tier?: string | null;
  paid_until?: string | null;
  hasProMember?: boolean | null;
  hasPlusMember?: boolean | null;
  isProShared?: boolean | null;
  effectivePlan?: string | null;
  members?: CrewLikeMember[] | null;
}

/**
 * Safely parses Firestore Timestamp, REST timestampValue, number (seconds or ms),
 * Date, or ISO string into epoch milliseconds.
 */
export function parsePlanExpiryMs(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw <= 0) return null;
    return raw < 1e11 ? Math.round(raw * 1000) : Math.round(raw);
  }

  if (raw instanceof Date) {
    const t = raw.getTime();
    return Number.isNaN(t) ? null : t;
  }

  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.toMillis === 'function') {
      const ms = (obj.toMillis as () => number)();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return Math.round(obj.seconds * 1000 + (typeof obj.nanoseconds === 'number' && Number.isFinite(obj.nanoseconds) ? obj.nanoseconds / 1e6 : 0));
    }
    if (typeof obj._seconds === 'number' && Number.isFinite(obj._seconds)) {
      return Math.round(obj._seconds * 1000 + (typeof obj._nanoseconds === 'number' && Number.isFinite(obj._nanoseconds) ? obj._nanoseconds / 1e6 : 0));
    }
    if (typeof obj.timestampValue === 'string') {
      const parsed = new Date(obj.timestampValue).getTime();
      return Number.isNaN(parsed) ? null : parsed;
    }
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        return num < 1e11 ? Math.round(num * 1000) : Math.round(num);
      }
    }
    const parsed = new Date(trimmed).getTime();
    return Number.isNaN(parsed) ? null : parsed;
  }

  return null;
}

/**
 * Numeric rank for plan comparison: free (0) < pro (1) < plus (2) < max (3).
 */
export function planRank(plan: string | null | undefined): number {
  const normalized = String(plan || '')
    .trim()
    .toLowerCase();
  if (
    normalized === 'max' ||
    normalized === 'max_monthly' ||
    normalized === 'max_annual' ||
    normalized === 'boardly_max' ||
    normalized === 'boardly max'
  ) {
    return 3;
  }
  if (
    normalized === 'plus' ||
    normalized === 'plus_monthly' ||
    normalized === 'plus_annual' ||
    normalized === 'boardly_plus' ||
    normalized === 'boardly plus'
  ) {
    return 2;
  }
  if (
    normalized === 'pro' ||
    normalized === 'pro_monthly' ||
    normalized === 'pro_annual' ||
    normalized === 'boardly_pro' ||
    normalized === 'boardly pro' ||
    normalized === 'premium'
  ) {
    return 1;
  }
  return 0;
}

/**
 * Normalizes any raw plan / planId string into a canonical PlanTier ('free' | 'pro' | 'plus' | 'max').
 */
export function normalizePlanTier(plan: string | null | undefined): PlanTier {
  const r = planRank(plan);
  if (r >= 3) return 'max';
  if (r === 2) return 'plus';
  if (r === 1) return 'pro';
  return 'free';
}

/**
 * Returns the tier ('pro' | 'plus' | 'max') of a paid plan ID.
 */
export function getPlanTierFromPlanId(rawPlanId: string | null | undefined): PaidPlanTier {
  const clean = String(rawPlanId || '')
    .trim()
    .toLowerCase();
  if (clean.startsWith('max') || clean === 'boardly_max') {
    return 'max';
  }
  if (clean.startsWith('plus') || clean === 'boardly_plus') {
    return 'plus';
  }
  return 'pro';
}

/**
 * Returns the billing cadence ('monthly' | 'annual') of a paid plan ID.
 */
export function getBillingFromPlanId(rawPlanId: string | null | undefined): PlanBillingPeriod {
  const clean = String(rawPlanId || '')
    .trim()
    .toLowerCase();
  if (clean.includes('annual') || clean.includes('year') || clean === '365') {
    return 'annual';
  }
  return 'monthly';
}

/**
 * Checks whether a user object carries verified Admin or SuperAdmin status.
 */
export function isSuperAdminUser(user: PlanLikeUser | null | undefined): boolean {
  if (!user) return false;
  if (user.isSuperAdmin === true || user.isSuperAdminClaim === true || user.isAdmin === true) {
    return true;
  }
  const role = String(user.role || '')
    .trim()
    .toLowerCase();
  return role === 'super_admin' || role === 'superadmin' || role === 'admin';
}

/**
 * Checks whether a user holds an active Boardly Examiner role.
 * Strictly isolated from Admin/SuperAdmin and plan tier.
 */
export function isExaminerUser(user: PlanLikeUser | null | undefined): boolean {
  if (!user) return false;
  if (user.isExaminer === true || user.isCaptain === true) return true;
  const role = String(user.role || '')
    .trim()
    .toLowerCase();
  if (
    role === 'captain' ||
    role === 'nakama_captain' ||
    role === 'examiner' ||
    role === 'boardly_examiner'
  ) {
    return true;
  }
  const capStatus = String(user.captainStatus || '')
    .trim()
    .toLowerCase();
  return capStatus === 'approved' || capStatus === 'active';
}

/** Backward-compatible alias for isExaminerUser */
export const isCaptainUser = isExaminerUser;

/**
 * Extracts the best expiry timestamp (ms) relevant to a user's current plan.
 */
export function getUserPlanExpiryMs(user: PlanLikeUser | null | undefined): number | null {
  if (!user) return null;
  const candidates = [
    parsePlanExpiryMs(user.maxUntil),
    parsePlanExpiryMs(user.plusUntil),
    parsePlanExpiryMs(user.planExpiresAt),
    parsePlanExpiryMs(user.premiumExpiresAt),
    parsePlanExpiryMs(user.proUntil),
  ].filter((v): v is number => v !== null);
  if (candidates.length === 0) return null;
  return Math.max(...candidates);
}

/**
 * Returns the user's active personal plan tier: 'free' | 'pro' | 'plus' | 'max'.
 */
export function getPlan(user: PlanLikeUser | null | undefined, nowMs: number = Date.now()): PlanTier {
  if (!user) return 'free';
  const isGuest = Boolean(user.isGuest || (user.uid && String(user.uid).startsWith('guest_')));
  if (isGuest) return 'free';

  if (isSuperAdminUser(user)) {
    return 'max';
  }

  const rawPlan = String(user.plan || '').trim().toLowerCase();
  const rawPlanTier = String(user.planTier || user.tier || '').trim().toLowerCase();
  const rawPlanId = String(user.maxPlanId || user.plusPlanId || user.proPlanId || user.planId || '')
    .trim()
    .toLowerCase();

  const maxUntilMs = parsePlanExpiryMs(user.maxUntil);
  const plusUntilMs = parsePlanExpiryMs(user.plusUntil);
  const proUntilMs = parsePlanExpiryMs(user.proUntil);
  const planExpMs = parsePlanExpiryMs(user.planExpiresAt);
  const premExpMs = parsePlanExpiryMs(user.premiumExpiresAt);

  const generalExpCandidates = [planExpMs, premExpMs].filter((v): v is number => v !== null);
  const generalExpMs = generalExpCandidates.length > 0 ? Math.max(...generalExpCandidates) : null;

  const examinerFloorTier: PlanTier = isExaminerUser(user) ? 'pro' : 'free';

  // Active Max check
  const isMarkedMax =
    rawPlan === 'max' ||
    rawPlan === 'max_monthly' ||
    rawPlan === 'max_annual' ||
    rawPlanTier === 'max' ||
    user.isMax === true ||
    rawPlanId.startsWith('max');

  if (isMarkedMax || (maxUntilMs !== null && maxUntilMs > nowMs)) {
    const maxEffectiveExp =
      maxUntilMs !== null && generalExpMs !== null
        ? Math.max(maxUntilMs, generalExpMs)
        : maxUntilMs !== null
          ? maxUntilMs
          : generalExpMs;

    if (maxEffectiveExp !== null) {
      return maxEffectiveExp > nowMs ? 'max' : examinerFloorTier;
    }
    return 'max';
  }

  // Active Plus check
  const isMarkedPlus =
    rawPlan === 'plus' ||
    rawPlan === 'plus_monthly' ||
    rawPlan === 'plus_annual' ||
    rawPlanTier === 'plus' ||
    user.isPlus === true ||
    rawPlanId.startsWith('plus');

  if (isMarkedPlus || (plusUntilMs !== null && plusUntilMs > nowMs)) {
    const plusEffectiveExp =
      plusUntilMs !== null && generalExpMs !== null
        ? Math.max(plusUntilMs, generalExpMs)
        : plusUntilMs !== null
          ? plusUntilMs
          : generalExpMs;

    if (plusEffectiveExp !== null) {
      return plusEffectiveExp > nowMs ? 'plus' : examinerFloorTier;
    }
    return 'plus';
  }

  // Active Pro check
  const isMarkedPro =
    rawPlan === 'pro' ||
    rawPlan === 'pro_monthly' ||
    rawPlan === 'pro_annual' ||
    rawPlan === 'premium' ||
    rawPlanTier === 'pro' ||
    user.isPro === true ||
    user.isPremium === true ||
    rawPlanId.startsWith('pro');

  const proExpCandidates = [proUntilMs, planExpMs, premExpMs].filter((v): v is number => v !== null);
  const proEffectiveExp = proExpCandidates.length > 0 ? Math.max(...proExpCandidates) : null;

  if (proEffectiveExp !== null && proEffectiveExp > nowMs) {
    return 'pro';
  }

  if (isMarkedPro) {
    if (proEffectiveExp !== null) {
      return proEffectiveExp > nowMs ? 'pro' : examinerFloorTier;
    }
    return 'pro';
  }

  if (user.effectivePlan) {
    const normalized = normalizePlanTier(user.effectivePlan);
    return planRank(normalized) >= planRank(examinerFloorTier) ? normalized : examinerFloorTier;
  }

  return examinerFloorTier;
}

/**
 * Returns the user's actual active subscription plan tier ('free' | 'pro' | 'plus' | 'max')
 * for badge display and plan-level UI, WITHOUT the synthetic Examiner-to-Pro entitlement floor.
 *
 * - Admins / SuperAdmins resolve to 'max' consistently everywhere.
 * - Guests always resolve to 'free'.
 * - Examiners without a real active paid subscription resolve to 'free' (even if legacy
 *   `approveCaptainApplication` set `premiumSource: 'captain_grant'` with no paid expiry).
 * - Examiners WITH a real active paid plan (Pro / Plus / Max) resolve to their real paid tier.
 */
export function getSubscriptionPlan(
  user: PlanLikeUser | null | undefined,
  nowMs: number = Date.now()
): PlanTier {
  if (!user) return 'free';
  const isGuest = Boolean(user.isGuest || (user.uid && String(user.uid).startsWith('guest_')));
  if (isGuest) return 'free';

  if (isSuperAdminUser(user)) {
    return 'max';
  }

  const rawPlan = String(user.plan || '').trim().toLowerCase();
  const rawPlanTier = String(user.planTier || user.tier || '').trim().toLowerCase();
  const rawPlanId = String(user.maxPlanId || user.plusPlanId || user.proPlanId || user.planId || '')
    .trim()
    .toLowerCase();
  const rawSource = String(user.premiumSource || '').trim().toLowerCase();

  const maxUntilMs = parsePlanExpiryMs(user.maxUntil);
  const plusUntilMs = parsePlanExpiryMs(user.plusUntil);
  const proUntilMs = parsePlanExpiryMs(user.proUntil);
  const planExpMs = parsePlanExpiryMs(user.planExpiresAt);
  const premExpMs = parsePlanExpiryMs(user.premiumExpiresAt);

  const generalExpCandidates = [planExpMs, premExpMs].filter((v): v is number => v !== null);
  const generalExpMs = generalExpCandidates.length > 0 ? Math.max(...generalExpCandidates) : null;

  // Active Max check
  const isMarkedMax =
    rawPlan === 'max' ||
    rawPlan === 'max_monthly' ||
    rawPlan === 'max_annual' ||
    rawPlanTier === 'max' ||
    user.isMax === true ||
    rawPlanId.startsWith('max');

  if (isMarkedMax || (maxUntilMs !== null && maxUntilMs > nowMs)) {
    const maxEffectiveExp =
      maxUntilMs !== null && generalExpMs !== null
        ? Math.max(maxUntilMs, generalExpMs)
        : maxUntilMs !== null
          ? maxUntilMs
          : generalExpMs;

    if (maxEffectiveExp !== null) {
      return maxEffectiveExp > nowMs ? 'max' : 'free';
    }
    return 'max';
  }

  // Active Plus check
  const isMarkedPlus =
    rawPlan === 'plus' ||
    rawPlan === 'plus_monthly' ||
    rawPlan === 'plus_annual' ||
    rawPlanTier === 'plus' ||
    user.isPlus === true ||
    rawPlanId.startsWith('plus');

  if (isMarkedPlus || (plusUntilMs !== null && plusUntilMs > nowMs)) {
    const plusEffectiveExp =
      plusUntilMs !== null && generalExpMs !== null
        ? Math.max(plusUntilMs, generalExpMs)
        : plusUntilMs !== null
          ? plusUntilMs
          : generalExpMs;

    if (plusEffectiveExp !== null) {
      return plusEffectiveExp > nowMs ? 'plus' : 'free';
    }
    return 'plus';
  }

  // Active Pro check
  const isMarkedPro =
    rawPlan === 'pro' ||
    rawPlan === 'pro_monthly' ||
    rawPlan === 'pro_annual' ||
    rawPlan === 'premium' ||
    rawPlanTier === 'pro' ||
    user.isPro === true ||
    user.isPremium === true ||
    rawPlanId.startsWith('pro');

  const proExpCandidates = [proUntilMs, planExpMs, premExpMs].filter((v): v is number => v !== null);
  const proEffectiveExp = proExpCandidates.length > 0 ? Math.max(...proExpCandidates) : null;

  if (proEffectiveExp !== null && proEffectiveExp > nowMs) {
    return 'pro';
  }

  if (isMarkedPro) {
    // Legacy captain_grant wrote plan:'pro' without any paid expiry — treat as role entitlement only, not a paid badge.
    if (rawSource === 'captain_grant' && proEffectiveExp === null) {
      return 'free';
    }
    if (proEffectiveExp !== null) {
      return proEffectiveExp > nowMs ? 'pro' : 'free';
    }
    return 'pro';
  }

  return 'free';
}

export function hasAtLeast(
  user: PlanLikeUser | PlanTier | null | undefined,
  requiredPlan: PlanTier,
  nowMs: number = Date.now()
): boolean {
  if (!user) return requiredPlan === 'free';
  const current: PlanTier = typeof user === 'string' ? normalizePlanTier(user) : getPlan(user, nowMs);
  return planRank(current) >= planRank(requiredPlan);
}

export function isPaid(
  user: PlanLikeUser | PlanTier | null | undefined,
  nowMs: number = Date.now()
): boolean {
  return hasAtLeast(user, 'pro', nowMs);
}

export function plusAndAbove(
  user: PlanLikeUser | PlanTier | null | undefined,
  nowMs: number = Date.now()
): boolean {
  return hasAtLeast(user, 'plus', nowMs);
}

export function isPlus(
  user: PlanLikeUser | PlanTier | null | undefined,
  nowMs: number = Date.now()
): boolean {
  return plusAndAbove(user, nowMs);
}

export function isMax(
  user: PlanLikeUser | PlanTier | null | undefined,
  nowMs: number = Date.now()
): boolean {
  return hasAtLeast(user, 'max', nowMs);
}

export function isProOnly(
  user: PlanLikeUser | PlanTier | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!user) return false;
  const current: PlanTier = typeof user === 'string' ? normalizePlanTier(user) : getPlan(user, nowMs);
  return current === 'pro';
}

/**
 * Study Crew has been removed. Retained as a safe no-op returning 'free' for legacy server callers.
 */
export function resolveEffectiveCrewPlan(
  _crew: CrewLikeDoc | null | undefined,
  _nowMs: number = Date.now(),
  _options?: { excludeSelfUid?: string | null; selfPersonalPlan?: PlanTier }
): PlanTier {
  return 'free';
}

/**
 * Resolves the user's effective personal plan tier.
 */
export function getEffectiveUserPlan(
  user: PlanLikeUser | null | undefined,
  _crew?: CrewLikeDoc | null,
  nowMs: number = Date.now()
): PlanTier {
  if (!user) return 'free';
  if (isSuperAdminUser(user)) return 'max';
  return getPlan(user, nowMs);
}

/**
 * Computes annual price from monthly price.
 * Defaults to Save 2 months (PKR 9,999 / 14,999 / 19,999; Kobans 99,990 / 149,990 / 199,990)
 * when no custom discount percentage is specified or when using DEFAULT_ANNUAL_DISCOUNT_PERCENT (17%).
 */
export function computeAnnualPrice(
  monthlyPrice: number,
  discountPercent?: number
): number {
  const safeMonthly = Math.max(0, Number(monthlyPrice) || 0);
  if (
    discountPercent === undefined ||
    discountPercent === null ||
    Math.round(Number(discountPercent)) === DEFAULT_ANNUAL_DISCOUNT_PERCENT
  ) {
    const rounded = Math.round(safeMonthly);
    if (rounded > 0 && rounded % 100 === 99) {
      return (rounded + 1) * DEFAULT_ANNUAL_MONTHS_BILLED - 1;
    }
    if (rounded > 0 && rounded % 1000 === 990) {
      return ((rounded / 10 + 1) * DEFAULT_ANNUAL_MONTHS_BILLED - 1) * 10;
    }
    return Math.round(safeMonthly * DEFAULT_ANNUAL_MONTHS_BILLED);
  }
  const safeDiscount = Math.min(90, Math.max(0, Number(discountPercent) || 0));
  return Math.round(safeMonthly * 12 * (1 - safeDiscount / 100));
}

export function computeProToPlusCreditDays(
  remainingProDays: number,
  proMonthlyPrice: number = DEFAULT_PLANS_CONFIG.pro.pricePkrMonthly,
  plusMonthlyPrice: number = DEFAULT_PLANS_CONFIG.plus.pricePkrMonthly
): number {
  const days = Math.max(0, Number(remainingProDays) || 0);
  const proP = Math.max(0, Number(proMonthlyPrice) || 0);
  const plusP = Math.max(1, Number(plusMonthlyPrice) || 1);
  if (days <= 0 || proP <= 0) return 0;
  return Math.floor((days * proP) / plusP);
}

export function getMonthlyAiCreditsForPlan(
  plan: PlanTier | string | null | undefined,
  config?: Partial<PlansConfigDoc> | null
): number {
  const tier = normalizePlanTier(plan);
  if (tier === 'max') {
    const val = Number(config?.max?.aiCreditsPerMonth);
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : DEFAULT_PLANS_CONFIG.max.aiCreditsPerMonth;
  }
  if (tier === 'plus') {
    const val = Number(config?.plus?.aiCreditsPerMonth);
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : DEFAULT_PLANS_CONFIG.plus.aiCreditsPerMonth;
  }
  if (tier === 'pro') {
    const val = Number(config?.pro?.aiCreditsPerMonth);
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : DEFAULT_PLANS_CONFIG.pro.aiCreditsPerMonth;
  }
  const val = Number(config?.free?.aiCreditsPerMonth);
  return Number.isFinite(val) && val > 0 ? Math.floor(val) : DEFAULT_PLANS_CONFIG.free.aiCreditsPerMonth;
}

export function getDailyAiCreditsForPlan(
  plan: PlanTier | string | null | undefined,
  config?: Partial<PlansConfigDoc> | null
): number {
  const tier = normalizePlanTier(plan);
  if (tier === 'max') {
    const val = Number(config?.max?.aiCreditsPerDay);
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : DEFAULT_PLANS_CONFIG.max.aiCreditsPerDay;
  }
  if (tier === 'plus') {
    const val = Number(config?.plus?.aiCreditsPerDay);
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : DEFAULT_PLANS_CONFIG.plus.aiCreditsPerDay;
  }
  if (tier === 'pro') {
    const val = Number(config?.pro?.aiCreditsPerDay);
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : DEFAULT_PLANS_CONFIG.pro.aiCreditsPerDay;
  }
  const val = Number(config?.free?.aiCreditsPerDay);
  return Number.isFinite(val) && val > 0 ? Math.floor(val) : DEFAULT_PLANS_CONFIG.free.aiCreditsPerDay;
}

export function normalizePlansConfig(raw?: Record<string, any> | null): PlansConfigDoc {
  if (!raw || typeof raw !== 'object') {
    return {
      free: { ...DEFAULT_PLANS_CONFIG.free },
      pro: { ...DEFAULT_PLANS_CONFIG.pro },
      plus: { ...DEFAULT_PLANS_CONFIG.plus },
      max: { ...DEFAULT_PLANS_CONFIG.max },
      annualDiscountPercent: DEFAULT_PLANS_CONFIG.annualDiscountPercent,
      kobansPerPkr: DEFAULT_PLANS_CONFIG.kobansPerPkr,
      pricingVersion: CURRENT_PRICING_VERSION,
      aishaAnimationsEnabled: true,
      updatedAt: null,
      updatedBy: null,
    };
  }

  const posInt = (val: unknown, fallback: number): number => {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : fallback;
  };

  const rawVersion = Number(raw.pricingVersion ?? 0);
  const rawProMo = Number(raw.pro?.pricePkrMonthly ?? raw.pro?.pricePkr ?? raw.proPricePkrMonthly);
  const rawPlusMo = Number(raw.plus?.pricePkrMonthly ?? raw.plus?.pricePkr ?? raw.plusPricePkrMonthly);
  const rawMaxMo = Number(raw.max?.pricePkrMonthly ?? raw.max?.pricePkr ?? raw.maxPricePkrMonthly);
  const isLegacyUnmigratedDefaults =
    !(rawVersion >= CURRENT_PRICING_VERSION) &&
    rawProMo === 199 &&
    rawPlusMo === 399 &&
    (!Number.isFinite(rawMaxMo) || rawMaxMo <= 0 || rawMaxMo === 699);

  const discountRaw = Number(raw.annualDiscountPercent ?? raw.annualDiscountPct);
  const annualDiscountPercent = isLegacyUnmigratedDefaults
    ? DEFAULT_PLANS_CONFIG.annualDiscountPercent
    : Number.isFinite(discountRaw) && discountRaw >= 0 && discountRaw <= 90
      ? Math.round(discountRaw)
      : DEFAULT_PLANS_CONFIG.annualDiscountPercent;

  const kobansPerPkr = posInt(raw.kobansPerPkr, DEFAULT_PLANS_CONFIG.kobansPerPkr);

  const proMonthlyPkr = isLegacyUnmigratedDefaults
    ? DEFAULT_PLANS_CONFIG.pro.pricePkrMonthly
    : posInt(
        raw.pro?.pricePkrMonthly ?? raw.pro?.pricePkr ?? raw.proPricePkrMonthly,
        DEFAULT_PLANS_CONFIG.pro.pricePkrMonthly
      );
  const proAnnualPkr = isLegacyUnmigratedDefaults
    ? DEFAULT_PLANS_CONFIG.pro.pricePkrAnnual
    : posInt(
        raw.pro?.pricePkrAnnual ?? raw.proPricePkrAnnual,
        computeAnnualPrice(proMonthlyPkr, annualDiscountPercent)
      );
  const proMonthlyKobans = isLegacyUnmigratedDefaults
    ? proMonthlyPkr * kobansPerPkr
    : posInt(
        raw.pro?.priceKobansMonthly ?? raw.pro?.priceKobans ?? raw.proPriceKobansMonthly,
        proMonthlyPkr * kobansPerPkr
      );
  const proAnnualKobans = isLegacyUnmigratedDefaults
    ? proAnnualPkr * kobansPerPkr
    : posInt(
        raw.pro?.priceKobansAnnual ?? raw.proPriceKobansAnnual,
        proAnnualPkr * kobansPerPkr
      );
  const proAiMonthly = posInt(
    raw.pro?.aiCreditsPerMonth ?? raw.proAiCreditsPerMonth,
    DEFAULT_PLANS_CONFIG.pro.aiCreditsPerMonth
  );
  const proAiDaily = posInt(
    raw.pro?.aiCreditsPerMonth ? Math.max(1, Math.ceil(proAiMonthly / 30)) : raw.pro?.aiCreditsPerDay ?? raw.proAiCreditsPerDay,
    DEFAULT_PLANS_CONFIG.pro.aiCreditsPerDay
  );

  const plusMonthlyPkr = isLegacyUnmigratedDefaults
    ? DEFAULT_PLANS_CONFIG.plus.pricePkrMonthly
    : posInt(
        raw.plus?.pricePkrMonthly ?? raw.plus?.pricePkr ?? raw.plusPricePkrMonthly,
        DEFAULT_PLANS_CONFIG.plus.pricePkrMonthly
      );
  const plusAnnualPkr = isLegacyUnmigratedDefaults
    ? DEFAULT_PLANS_CONFIG.plus.pricePkrAnnual
    : posInt(
        raw.plus?.pricePkrAnnual ?? raw.plusPricePkrAnnual,
        computeAnnualPrice(plusMonthlyPkr, annualDiscountPercent)
      );
  const plusMonthlyKobans = isLegacyUnmigratedDefaults
    ? plusMonthlyPkr * kobansPerPkr
    : posInt(
        raw.plus?.priceKobansMonthly ?? raw.plus?.priceKobans ?? raw.plusPriceKobansMonthly,
        plusMonthlyPkr * kobansPerPkr
      );
  const plusAnnualKobans = isLegacyUnmigratedDefaults
    ? plusAnnualPkr * kobansPerPkr
    : posInt(
        raw.plus?.priceKobansAnnual ?? raw.plusPriceKobansAnnual,
        plusAnnualPkr * kobansPerPkr
      );
  const plusAiMonthly = posInt(
    raw.plus?.aiCreditsPerMonth ?? raw.plusAiCreditsPerMonth,
    DEFAULT_PLANS_CONFIG.plus.aiCreditsPerMonth
  );
  const plusAiDaily = posInt(
    raw.plus?.aiCreditsPerMonth ? Math.max(1, Math.ceil(plusAiMonthly / 30)) : raw.plus?.aiCreditsPerDay ?? raw.plusAiCreditsPerDay,
    DEFAULT_PLANS_CONFIG.plus.aiCreditsPerDay
  );

  const maxMonthlyPkr = isLegacyUnmigratedDefaults
    ? DEFAULT_PLANS_CONFIG.max.pricePkrMonthly
    : posInt(
        raw.max?.pricePkrMonthly ?? raw.max?.pricePkr ?? raw.maxPricePkrMonthly,
        DEFAULT_PLANS_CONFIG.max.pricePkrMonthly
      );
  const maxAnnualPkr = isLegacyUnmigratedDefaults
    ? DEFAULT_PLANS_CONFIG.max.pricePkrAnnual
    : posInt(
        raw.max?.pricePkrAnnual ?? raw.maxPricePkrAnnual,
        computeAnnualPrice(maxMonthlyPkr, annualDiscountPercent)
      );
  const maxMonthlyKobans = isLegacyUnmigratedDefaults
    ? maxMonthlyPkr * kobansPerPkr
    : posInt(
        raw.max?.priceKobansMonthly ?? raw.max?.priceKobans ?? raw.maxPriceKobansMonthly,
        maxMonthlyPkr * kobansPerPkr
      );
  const maxAnnualKobans = isLegacyUnmigratedDefaults
    ? maxAnnualPkr * kobansPerPkr
    : posInt(
        raw.max?.priceKobansAnnual ?? raw.maxPriceKobansAnnual,
        maxAnnualPkr * kobansPerPkr
      );
  const maxAiMonthly = posInt(
    raw.max?.aiCreditsPerMonth ?? raw.maxAiCreditsPerMonth,
    DEFAULT_PLANS_CONFIG.max.aiCreditsPerMonth
  );
  const maxAiDaily = posInt(
    raw.max?.aiCreditsPerMonth ? Math.max(1, Math.ceil(maxAiMonthly / 30)) : raw.max?.aiCreditsPerDay ?? raw.maxAiCreditsPerDay,
    DEFAULT_PLANS_CONFIG.max.aiCreditsPerDay
  );

  const freeAiMonthly = posInt(
    raw.free?.aiCreditsPerMonth ?? raw.freeAiCreditsPerMonth,
    DEFAULT_PLANS_CONFIG.free.aiCreditsPerMonth
  );
  const freeAiDaily = posInt(
    raw.free?.aiCreditsPerMonth ? Math.max(1, Math.ceil(freeAiMonthly / 30)) : raw.free?.aiCreditsPerDay ?? raw.freeAiCreditsPerDay,
    DEFAULT_PLANS_CONFIG.free.aiCreditsPerDay
  );

  const aishaAnimationsEnabled =
    typeof raw.aishaAnimationsEnabled === 'boolean' ? raw.aishaAnimationsEnabled : true;

  return {
    free: {
      aiCreditsPerMonth: freeAiMonthly,
      aiCreditsPerDay: freeAiDaily,
    },
    pro: {
      pricePkrMonthly: proMonthlyPkr,
      pricePkrAnnual: proAnnualPkr,
      priceKobansMonthly: proMonthlyKobans,
      priceKobansAnnual: proAnnualKobans,
      aiCreditsPerMonth: proAiMonthly,
      aiCreditsPerDay: proAiDaily,
    },
    plus: {
      pricePkrMonthly: plusMonthlyPkr,
      pricePkrAnnual: plusAnnualPkr,
      priceKobansMonthly: plusMonthlyKobans,
      priceKobansAnnual: plusAnnualKobans,
      aiCreditsPerMonth: plusAiMonthly,
      aiCreditsPerDay: plusAiDaily,
    },
    max: {
      pricePkrMonthly: maxMonthlyPkr,
      pricePkrAnnual: maxAnnualPkr,
      priceKobansMonthly: maxMonthlyKobans,
      priceKobansAnnual: maxAnnualKobans,
      aiCreditsPerMonth: maxAiMonthly,
      aiCreditsPerDay: maxAiDaily,
    },
    annualDiscountPercent,
    kobansPerPkr,
    pricingVersion: CURRENT_PRICING_VERSION,
    aishaAnimationsEnabled,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : null,
  };
}

export interface FormatPlanLabelOptions {
  isGuest?: boolean;
  loading?: boolean;
  freeLabel?: string;
  guestLabel?: string;
  nowMs?: number;
}

export function formatPlanLabel(
  input: PlanLikeUser | PlanTier | string | null | undefined,
  options?: FormatPlanLabelOptions
): string {
  if (options?.loading) return '';

  const isGuestAccount = Boolean(
    options?.isGuest ||
      (input &&
        typeof input === 'object' &&
        (input.isGuest === true || (input.uid && String(input.uid).startsWith('guest_'))))
  );
  if (isGuestAccount) {
    return options?.guestLabel ?? 'Guest';
  }

  let tier: PlanTier;
  if (!input) {
    tier = 'free';
  } else if (typeof input === 'string') {
    tier = normalizePlanTier(input);
  } else {
    tier = getPlan(input, options?.nowMs ?? Date.now());
  }

  return tier === 'free' ? options?.freeLabel ?? 'Free' : BOARDLY_PLANS[tier].name;
}

// Format from a stable ID or tier, never from a historical planName snapshot.
export function formatPlanPassLabel(tier: PaidPlanTier, billing: 'monthly' | 'annual' | 'custom'): string {
  const suffix = billing === 'annual' ? ' · Annual' : billing === 'monthly' ? ' · Monthly' : '';
  return BOARDLY_PLANS[tier].name + suffix;
}

export function getPlanDisplayName(plan: PlanTier | string | null | undefined): string {
  return formatPlanLabel(plan);
}

// ============================================================================
// SINGLE CANONICAL PLAN EXPIRY CALCULATOR (PKT / Asia/Karachi, UTC+05:00)
// ============================================================================

export const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const PLAN_DAY_MS = 24 * 60 * 60 * 1000;

export function pktEndOfDayMs(year: number, monthIndex: number, day: number): number {
  return Date.UTC(year, monthIndex, day, 23, 59, 59, 999) - PKT_OFFSET_MS;
}

export function getPktDateParts(ms: number): {
  year: number;
  monthIndex: number;
  day: number;
  dayIndex: number;
} {
  const shifted = new Date(ms + PKT_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const monthIndex = shifted.getUTCMonth();
  const day = shifted.getUTCDate();
  const dayIndex = Math.floor(Date.UTC(year, monthIndex, day) / PLAN_DAY_MS);
  return { year, monthIndex, day, dayIndex };
}

export function getPktCalendarDaysLeft(expiryMs: number, nowMs: number = Date.now()): number {
  if (!Number.isFinite(expiryMs) || expiryMs <= nowMs) return 0;
  const diffDays = getPktDateParts(expiryMs).dayIndex - getPktDateParts(nowMs).dayIndex;
  return Math.max(1, diffDays);
}

export function formatPktDateLabel(msOrDate: number | Date): string {
  const date = typeof msOrDate === 'number' ? new Date(msOrDate) : msOrDate;
  if (Number.isNaN(date.getTime())) return 'N/A';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export interface CalculatePlanExpiryInput {
  currentTier: PlanTier;
  targetTier: PaidPlanTier;
  currentExpiryRaw?: unknown;
  purchasedDays: number;
  nowMs?: number;
}

export interface CalculatePlanExpiryResult {
  baseMs: number;
  currentExpiryMs: number | null;
  previousExpiryMs: number | null;
  isCurrentlyActive: boolean;
  wasAlreadyActive: boolean;
  isSameTierExtension: boolean;
  replacesActivePro: boolean;
  replacedProDaysRemaining: number;
  extraCreditDays: number;
  daysAdded: number;
  newExpiryMs: number;
  newExpiryIso: string;
  newExpiryDate: Date;
  currentExpiryFormatted: string | null;
  previousExpiryLabel: string | null;
  newExpiryFormatted: string;
  newExpiryLabel: string;
  daysRemainingAfter: number;
}

export function calculatePlanExpiryPkt(
  input: CalculatePlanExpiryInput
): CalculatePlanExpiryResult {
  const nowMs =
    typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const daysAdded = Math.max(1, Math.floor(Number(input.purchasedDays) || 0));
  const parsedCurrent = parsePlanExpiryMs(input.currentExpiryRaw);
  const hasActiveCurrent = parsedCurrent !== null && parsedCurrent > nowMs;

  const isSameTierExtension = hasActiveCurrent && input.currentTier === input.targetTier;
  const replacesActivePro =
    hasActiveCurrent && planRank(input.targetTier) > planRank(input.currentTier) && input.currentTier !== 'free';
  const replacedProDaysRemaining =
    replacesActivePro && parsedCurrent !== null
      ? getPktCalendarDaysLeft(parsedCurrent, nowMs)
      : 0;

  const baseMs =
    isSameTierExtension && parsedCurrent !== null ? Math.max(nowMs, parsedCurrent) : nowMs;
  const basePkt = getPktDateParts(baseMs);
  const newExpiryMs = pktEndOfDayMs(basePkt.year, basePkt.monthIndex, basePkt.day + daysAdded);
  const newExpiryIso = new Date(newExpiryMs).toISOString();
  const daysRemainingAfter = getPktCalendarDaysLeft(newExpiryMs, nowMs);

  const previousLabel =
    hasActiveCurrent && parsedCurrent !== null ? formatPktDateLabel(parsedCurrent) : null;
  const newLabel = formatPktDateLabel(newExpiryMs);

  return {
    baseMs,
    currentExpiryMs: hasActiveCurrent ? parsedCurrent : null,
    previousExpiryMs: hasActiveCurrent ? parsedCurrent : null,
    isCurrentlyActive: isSameTierExtension,
    wasAlreadyActive: isSameTierExtension,
    isSameTierExtension,
    replacesActivePro,
    replacedProDaysRemaining,
    extraCreditDays: 0,
    daysAdded,
    newExpiryMs,
    newExpiryIso,
    newExpiryDate: new Date(newExpiryMs),
    currentExpiryFormatted: previousLabel,
    previousExpiryLabel: previousLabel,
    newExpiryFormatted: newLabel,
    newExpiryLabel: newLabel,
    daysRemainingAfter,
  };
}

// Apply only at the sale boundary. Saved plan configuration and wallet balances stay at face value.
export function newYearPlanPrice(list: number): number {
  return list > 0 ? Math.max(1, Math.round(list * 0.9)) : 0;
}

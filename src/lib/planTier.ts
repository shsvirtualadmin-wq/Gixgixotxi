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
export const PLUS_ALREADY_INCLUDES_PRO_MSG = 'You already have Plus, which includes Pro.';
export const MAX_ALREADY_INCLUDES_LOWER_MSG = 'You already have Boardly Max, our highest tier.';

export interface PlanLimitsSpec {
  aiCreditsPerDay: number;
  aiCreditsPerMonth: number;
  practiceTestsPerDay: number;
  grandLineMocksPerDay: number;
  commonsPostsPerDay: number;
  chatMessagesPerDay: number;
  pdfDownloadsPerHour: number;
  adFree: boolean;
  aiThinkingDepth: 'Quick & Balanced' | 'Deep Thinking' | 'Deep & Max Thinking' | 'Priority Deep & Max';
}

export interface BoardlyPlanSpec {
  tier: PlanTier;
  name: string;
  shortName: string;
  tagline: string;
  pricePkrMonthly: number;
  priceKobansMonthly: number;
  limits: PlanLimitsSpec;
  highlights: string[];
}

export const BOARDLY_PLANS: Record<PlanTier, BoardlyPlanSpec> = {
  free: {
    tier: 'free',
    name: 'Free',
    shortName: 'Free',
    tagline: 'Essential daily exam practice and Commons study access.',
    pricePkrMonthly: 0,
    priceKobansMonthly: 0,
    limits: {
      aiCreditsPerDay: 5,
      aiCreditsPerMonth: 150,
      practiceTestsPerDay: 2,
      grandLineMocksPerDay: 3,
      commonsPostsPerDay: 10,
      chatMessagesPerDay: 40,
      pdfDownloadsPerHour: 10,
      adFree: false,
      aiThinkingDepth: 'Quick & Balanced',
    },
    highlights: [
      '5 AI Mentor credits / day (150 / month)',
      '2 Practice Tests / day',
      '3 Grand Line Mocks / day',
      '10 Commons posts / day',
      '40 Chat messages / day',
      '10 PDF downloads / hour',
    ],
  },
  pro: {
    tier: 'pro',
    name: 'Boardly Pro',
    shortName: 'Pro',
    tagline: 'Built for consistent daily drilling, AI walkthroughs, and ad-free focus.',
    pricePkrMonthly: 199,
    priceKobansMonthly: 1990,
    limits: {
      aiCreditsPerDay: 50,
      aiCreditsPerMonth: 1500,
      practiceTestsPerDay: 15,
      grandLineMocksPerDay: 15,
      commonsPostsPerDay: 30,
      chatMessagesPerDay: 200,
      pdfDownloadsPerHour: 30,
      adFree: true,
      aiThinkingDepth: 'Deep Thinking',
    },
    highlights: [
      '50 AI Mentor credits / day (1,500 / month)',
      '15 Practice Tests / day',
      '15 Grand Line Mocks / day',
      '30 Commons posts / day',
      '200 Chat messages / day',
      '30 PDF downloads / hour',
      'Ad-free experience & Pro Plan Seal',
    ],
  },
  plus: {
    tier: 'plus',
    name: 'Boardly Plus',
    shortName: 'Plus',
    tagline: 'High-volume mock preparation with extended AI mentorship and analytics.',
    pricePkrMonthly: 399,
    priceKobansMonthly: 3990,
    limits: {
      aiCreditsPerDay: 120,
      aiCreditsPerMonth: 3600,
      practiceTestsPerDay: 40,
      grandLineMocksPerDay: 40,
      commonsPostsPerDay: 75,
      chatMessagesPerDay: 500,
      pdfDownloadsPerHour: 60,
      adFree: true,
      aiThinkingDepth: 'Deep & Max Thinking',
    },
    highlights: [
      '120 AI Mentor credits / day (3,600 / month)',
      '40 Practice Tests / day',
      '40 Grand Line Mocks / day',
      '75 Commons posts / day',
      '500 Chat messages / day',
      '60 PDF downloads / hour',
      'Ad-free experience & Plus Plan Seal',
    ],
  },
  max: {
    tier: 'max',
    name: 'Boardly Max',
    shortName: 'Max',
    tagline: 'Maximum daily capacity for intensive MDCAT, NET, ECAT & FSc prep.',
    pricePkrMonthly: 799,
    priceKobansMonthly: 7990,
    limits: {
      aiCreditsPerDay: 300,
      aiCreditsPerMonth: 9000,
      practiceTestsPerDay: 100,
      grandLineMocksPerDay: 100,
      commonsPostsPerDay: 150,
      chatMessagesPerDay: 1500,
      pdfDownloadsPerHour: 150,
      adFree: true,
      aiThinkingDepth: 'Priority Deep & Max',
    },
    highlights: [
      '300 AI Mentor credits / day (9,000 / month)',
      '100 Practice Tests / day',
      '100 Grand Line Mocks / day',
      '150 Commons posts / day',
      '1,500 Chat messages / day',
      '150 PDF downloads / hour',
      'Priority AI responses, Ad-free & Max Plan Seal',
    ],
  },
};

export interface PlanTierPricingConfig {
  pricePkrMonthly: number;
  priceKobansMonthly: number;
  aiCreditsPerDay: number;
}

export interface PlansConfigDoc {
  free: {
    aiCreditsPerDay: number;
  };
  pro: PlanTierPricingConfig;
  plus: PlanTierPricingConfig;
  max: PlanTierPricingConfig;
  annualDiscountPercent: number; // e.g. 25 means -25% off 12 * monthly
  kobansPerPkr: number; // default 10
  aishaAnimationsEnabled?: boolean;
  updatedAt?: string | null;
  updatedBy?: string | null;
}

export const DEFAULT_PLANS_CONFIG: PlansConfigDoc = {
  free: {
    aiCreditsPerDay: BOARDLY_PLANS.free.limits.aiCreditsPerDay,
  },
  pro: {
    pricePkrMonthly: BOARDLY_PLANS.pro.pricePkrMonthly,
    priceKobansMonthly: BOARDLY_PLANS.pro.priceKobansMonthly,
    aiCreditsPerDay: BOARDLY_PLANS.pro.limits.aiCreditsPerDay,
  },
  plus: {
    pricePkrMonthly: BOARDLY_PLANS.plus.pricePkrMonthly,
    priceKobansMonthly: BOARDLY_PLANS.plus.priceKobansMonthly,
    aiCreditsPerDay: BOARDLY_PLANS.plus.limits.aiCreditsPerDay,
  },
  max: {
    pricePkrMonthly: BOARDLY_PLANS.max.pricePkrMonthly,
    priceKobansMonthly: BOARDLY_PLANS.max.priceKobansMonthly,
    aiCreditsPerDay: BOARDLY_PLANS.max.limits.aiCreditsPerDay,
  },
  annualDiscountPercent: 25,
  kobansPerPkr: KOBANS_PER_PKR,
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
      return Math.round(obj.seconds * 1000);
    }
    if (typeof obj._seconds === 'number' && Number.isFinite(obj._seconds)) {
      return Math.round(obj._seconds * 1000);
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
 * Computes annual price from monthly price and discount percentage (default 25%).
 */
export function computeAnnualPrice(monthlyPrice: number, discountPercent: number = 25): number {
  const safeMonthly = Math.max(0, Number(monthlyPrice) || 0);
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
      aishaAnimationsEnabled: true,
      updatedAt: null,
      updatedBy: null,
    };
  }

  const posInt = (val: unknown, fallback: number): number => {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : fallback;
  };

  const discountRaw = Number(raw.annualDiscountPercent ?? raw.annualDiscountPct);
  const annualDiscountPercent =
    Number.isFinite(discountRaw) && discountRaw >= 0 && discountRaw <= 90
      ? Math.round(discountRaw)
      : DEFAULT_PLANS_CONFIG.annualDiscountPercent;

  const kobansPerPkr = posInt(raw.kobansPerPkr, DEFAULT_PLANS_CONFIG.kobansPerPkr);

  const proMonthlyPkr = posInt(
    raw.pro?.pricePkrMonthly ?? raw.pro?.pricePkr ?? raw.proPricePkrMonthly,
    DEFAULT_PLANS_CONFIG.pro.pricePkrMonthly
  );
  const proMonthlyKobans = posInt(
    raw.pro?.priceKobansMonthly ?? raw.pro?.priceKobans ?? raw.proPriceKobansMonthly,
    proMonthlyPkr * kobansPerPkr
  );
  const proAiCredits = posInt(
    raw.pro?.aiCreditsPerDay ?? raw.proAiCreditsPerDay,
    DEFAULT_PLANS_CONFIG.pro.aiCreditsPerDay
  );

  const plusMonthlyPkr = posInt(
    raw.plus?.pricePkrMonthly ?? raw.plus?.pricePkr ?? raw.plusPricePkrMonthly,
    DEFAULT_PLANS_CONFIG.plus.pricePkrMonthly
  );
  const plusMonthlyKobans = posInt(
    raw.plus?.priceKobansMonthly ?? raw.plus?.priceKobans ?? raw.plusPriceKobansMonthly,
    plusMonthlyPkr * kobansPerPkr
  );
  const plusAiCredits = posInt(
    raw.plus?.aiCreditsPerDay ?? raw.plusAiCreditsPerDay,
    DEFAULT_PLANS_CONFIG.plus.aiCreditsPerDay
  );

  const maxMonthlyPkr = posInt(
    raw.max?.pricePkrMonthly ?? raw.max?.pricePkr ?? raw.maxPricePkrMonthly,
    DEFAULT_PLANS_CONFIG.max.pricePkrMonthly
  );
  const maxMonthlyKobans = posInt(
    raw.max?.priceKobansMonthly ?? raw.max?.priceKobans ?? raw.maxPriceKobansMonthly,
    maxMonthlyPkr * kobansPerPkr
  );
  const maxAiCredits = posInt(
    raw.max?.aiCreditsPerDay ?? raw.maxAiCreditsPerDay,
    DEFAULT_PLANS_CONFIG.max.aiCreditsPerDay
  );

  const freeAiCredits = posInt(
    raw.free?.aiCreditsPerDay ?? raw.freeAiCreditsPerDay,
    DEFAULT_PLANS_CONFIG.free.aiCreditsPerDay
  );

  const aishaAnimationsEnabled =
    typeof raw.aishaAnimationsEnabled === 'boolean' ? raw.aishaAnimationsEnabled : true;

  return {
    free: { aiCreditsPerDay: freeAiCredits },
    pro: {
      pricePkrMonthly: proMonthlyPkr,
      priceKobansMonthly: proMonthlyKobans,
      aiCreditsPerDay: proAiCredits,
    },
    plus: {
      pricePkrMonthly: plusMonthlyPkr,
      priceKobansMonthly: plusMonthlyKobans,
      aiCreditsPerDay: plusAiCredits,
    },
    max: {
      pricePkrMonthly: maxMonthlyPkr,
      priceKobansMonthly: maxMonthlyKobans,
      aiCreditsPerDay: maxAiCredits,
    },
    annualDiscountPercent,
    kobansPerPkr,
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

  if (tier === 'max') return 'Boardly Max';
  if (tier === 'plus') return 'Boardly Plus';
  if (tier === 'pro') return 'Boardly Pro';
  return options?.freeLabel ?? 'Free';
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

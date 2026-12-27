import { useLivePlanTrial, type LivePlanTrial } from './useLivePlanTrial';
import { useState, useEffect, useCallback, useRef } from 'react';
import { collection, getDocs, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db, auth } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { useUserProfile, forceRefreshUserProfile } from './useUserProfile';
import { usePlansConfig } from './usePlansConfig';
import { clearAllUserPlanCaches, readOptimisticUserSnapshot } from '@/lib/swrCache';
import { readCachedUserBadge, writeCachedUserBadge } from '@/lib/planBadgeCache';
import {
  canUseCustomMedia,
  clearCachedUserMedia,
  getAvatar,
  getBanner,
  writeCachedUserMedia,
} from '@/lib/userMedia';
import { invalidatePublicProfileCache } from '@/services/publicProfileService';
import {
  resolveUnifiedPlanStatus,
  parseExpiryMillis,
  type UnifiedPlanStatusResult,
} from '@/config/plans';
import {
  formatPlanLabel,
  getPlan,
  getSubscriptionPlan,
  isExaminerUser,
  normalizePlanTier,
  planRank,
  type PlanTier,
  type PlansConfigDoc,
} from '@/lib/planTier';

export interface EffectivePlanResult {
  /** True for Pro, Plus, Max, and Admin/SuperAdmin (equivalent to hasAtLeast('pro')) */
  isPro: boolean;
  /** True for Plus, Max, and Admin/SuperAdmin (equivalent to hasAtLeast('plus')) */
  isPlus: boolean;
  /** True for Max and Admin/SuperAdmin (equivalent to hasAtLeast('max')) */
  isMax: boolean;
  /** True for any paid plan (Pro, Plus, Max, or Admin/SuperAdmin) */
  isPaid: boolean;
  /** Legacy compatibility boolean for paid-tier unlock gates (never displayed as "Unlimited" in UI) */
  isUnlimited: boolean;
  isSuperAdmin: boolean;
  source: 'superadmin' | 'personal' | 'none';
  plan: PlanTier;
  planTier: PlanTier;
  /** Actual paid subscription tier for badge display (excludes synthetic Examiner-to-Pro entitlement floor). */
  subscriptionPlan: PlanTier;
  /** Canonical human-readable plan label ('Boardly Max' | 'Boardly Plus' | 'Boardly Pro' | 'Free') */
  planLabel: string;
  crewPlanTier: PlanTier;
  crewName?: string;
  loading: boolean;
  planLoaded: boolean;
  status: 'loading' | 'ready' | 'error';
  error?: string | null;
  planStatus: UnifiedPlanStatusResult;
  refreshPlanStatus: () => Promise<void>;
  paymentRequests?: any[];
  hasAtLeast: (required: PlanTier) => boolean;
  plusAndAbove: boolean;
  /**
   * Badge render state:
   * - 'ready': Live Firestore profile (and claims) resolved
   * - 'cached': Immediately rendered from user's localStorage badge cache while Firestore loads
   * - 'loading': No localStorage cache yet and Firestore hasn't arrived (render neutral skeleton, never a default tier)
   */
  badgeState: 'loading' | 'cached' | 'ready';
  badgePlanTier: PlanTier | null;
  badgeIsAdmin: boolean;
  badgeIsExaminer: boolean;
  activeTrial?: LivePlanTrial | null;
}

export const SUPER_ADMIN_EMAILS: string[] = [];
export const SUPER_ADMIN_UID = '';
export const SUPER_ADMIN_UIDS: string[] = [];

export function isSuperAdminEmailOrRole(
  _email?: string | null,
  _role?: string | null,
  _uid?: string | null,
  isSuperAdminClaim?: boolean
): boolean {
  return isSuperAdminClaim === true;
}

const planMemoryCache = new Map<string, EffectivePlanResult>();
const loggedPlanDisagreements = new Set<string>();

export function clearPlanCache(uid?: string) {
  if (uid) {
    planMemoryCache.delete(uid);
  } else {
    planMemoryCache.clear();
    loggedPlanDisagreements.clear();
  }
}

export function warnIfPlanSourcesDisagree(params: {
  uid?: string | null;
  livePlan: PlanTier;
  sourceName: string;
  otherPlan: string | null | undefined;
}): void {
  const { uid, livePlan, sourceName, otherPlan } = params;
  if (!uid || !otherPlan) return;
  const normalizedOther = normalizePlanTier(otherPlan);
  if (normalizedOther === livePlan) return;
  const dedupeKey = `${uid}|${sourceName}|${livePlan}|${normalizedOther}`;
  if (loggedPlanDisagreements.has(dedupeKey)) return;
  loggedPlanDisagreements.add(dedupeKey);
  console.warn(
    `[Boardly Plan] Plan mismatch detected for uid=${uid}: live profile says "${livePlan}", while ${sourceName} says "${normalizedOther}". Using live profile as single source of truth.`
  );
}

export interface PlanResolverInput {
  email?: string | null;
  role?: string | null;
  uid?: string | null;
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
  premiumSource?: string | null;
  pendingRequests?: Array<Record<string, any>> | null;
  plansConfig?: Partial<PlansConfigDoc> | null;
  nowMs?: number;
  crew?: any;
  inCrew?: boolean;
  isSuperAdminClaim?: boolean;
  isExaminer?: boolean | null;
  isCaptain?: boolean | null;
  captainStatus?: string | null;
}

export function isCrewPaidActive(_paidUntil?: string | null, _nowMs: number = Date.now()): boolean {
  return false;
}

const noopRefresh = async () => {};

export function formatEffectivePlanLabel(tier: PlanTier, isSuperAdmin: boolean): string {
  return formatPlanLabel(isSuperAdmin ? 'max' : tier);
}

function makeResult(
  tier: PlanTier,
  subscriptionTier: PlanTier,
  source: EffectivePlanResult['source'],
  isSuperAdmin: boolean,
  planStatus: UnifiedPlanStatusResult
): EffectivePlanResult {
  const isPaidVal = planRank(tier) >= 1;
  const isPlusVal = planRank(tier) >= 2;
  const isMaxVal = planRank(tier) >= 3;
  return {
    isPro: isPaidVal,
    isPlus: isPlusVal,
    isMax: isMaxVal,
    isPaid: isPaidVal,
    isUnlimited: isPaidVal,
    isSuperAdmin,
    source,
    plan: tier,
    planTier: tier,
    subscriptionPlan: subscriptionTier,
    planLabel: formatEffectivePlanLabel(tier, isSuperAdmin),
    crewPlanTier: 'free',
    crewName: undefined,
    loading: false,
    planLoaded: true,
    status: 'ready',
    error: null,
    planStatus,
    refreshPlanStatus: noopRefresh,
    hasAtLeast: (required: PlanTier) => planRank(tier) >= planRank(required),
    plusAndAbove: isPlusVal,
    badgeState: 'ready',
    badgePlanTier: isSuperAdmin ? 'max' : subscriptionTier,
    badgeIsAdmin: isSuperAdmin,
    badgeIsExaminer: false,
  };
}

export function resolveEffectivePlan(input: PlanResolverInput): EffectivePlanResult {
  const nowMs =
    typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const isSuper = isSuperAdminEmailOrRole(
    input.email,
    input.role,
    input.uid,
    input.isSuperAdminClaim
  );

  const isExaminerAccount =
    !input.isGuest &&
    isExaminerUser({
      role: input.role,
      isExaminer: input.isExaminer,
      isCaptain: input.isCaptain,
      captainStatus: input.captainStatus,
    });

  const personalPlan: PlanTier = getPlan(
    {
      uid: input.uid,
      email: input.email,
      role: isExaminerAccount ? 'captain' : 'student',
      isExaminer: isExaminerAccount,
      isCaptain: isExaminerAccount,
      captainStatus: input.captainStatus,
      isGuest: input.isGuest,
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

  const unifiedStatus = resolveUnifiedPlanStatus({
    uid: input.uid,
    email: input.email,
    role: isExaminerAccount ? 'captain' : input.role,
    isExaminer: isExaminerAccount,
    isCaptain: isExaminerAccount,
    captainStatus: input.captainStatus,
    isGuest: input.isGuest,
    plan: input.plan,
    planTier: input.planTier,
    isPro: input.isPro,
    isPlus: input.isPlus,
    isMax: input.isMax,
    isPremium: input.isPremium,
    proPlanId: input.proPlanId,
    plusPlanId: input.plusPlanId,
    maxPlanId: input.maxPlanId,
    planStartedAt: input.planStartedAt,
    updatedAt: input.updatedAt,
    proUntil: input.proUntil,
    plusUntil: input.plusUntil,
    maxUntil: input.maxUntil,
    planExpiresAt: input.planExpiresAt,
    premiumExpiresAt: input.premiumExpiresAt,
    pendingRequests: input.pendingRequests,
    isSuperAdmin: isSuper,
    plansConfig: input.plansConfig,
    nowMs,
  });

  const actualSubPlan: PlanTier = isSuper
    ? 'max'
    : getSubscriptionPlan(
        {
          uid: input.uid,
          email: input.email,
          role: 'student',
          isGuest: input.isGuest,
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
          premiumSource: input.premiumSource,
        },
        nowMs
      );

  if (isSuper) {
    return makeResult('max', 'max', 'superadmin', true, unifiedStatus);
  }

  if (planRank(personalPlan) >= 1) {
    return makeResult(personalPlan, actualSubPlan, 'personal', false, unifiedStatus);
  }

  return makeResult('free', 'free', 'none', false, unifiedStatus);
}

interface SharedPaymentRequestsEntry {
  requests: Array<Record<string, any>>;
  serverTimeOffsetMs: number;
  loading: boolean;
  subscribers: Set<() => void>;
  unsub: (() => void) | null;
}

const paymentRequestsRegistry = new Map<string, SharedPaymentRequestsEntry>();

function notifyPaymentRequestsSubscribers(uid: string) {
  const entry = paymentRequestsRegistry.get(uid);
  if (!entry) return;
  for (const cb of entry.subscribers) {
    try {
      cb();
    } catch {
      // Ignore callback error
    }
  }
}

export function teardownEffectivePlanListeners(): void {
  for (const [, entry] of paymentRequestsRegistry) {
    if (entry.unsub) {
      try {
        entry.unsub();
      } catch {
        // Ignore
      }
      entry.unsub = null;
    }
  }
  paymentRequestsRegistry.clear();
}

export async function forceRefreshPaymentRequests(uid?: string | null): Promise<void> {
  if (!uid || uid.startsWith('guest_')) return;
  const entry = paymentRequestsRegistry.get(uid);
  try {
    const q = query(collection(db, 'paymentRequests'), where('userId', '==', uid), limit(25));
    const snap = await getDocs(q);
    const docs = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) }));
    if (entry) {
      entry.requests = docs;
      entry.loading = false;
      notifyPaymentRequestsSubscribers(uid);
    }
  } catch {
    // Ignore transient Firestore error
  }

  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return;
    const res = await fetch('/api/pro/status', {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const payload = await res.json();
      if (payload && typeof payload.serverNowMs === 'number' && entry) {
        entry.serverTimeOffsetMs = payload.serverNowMs - Date.now();
        notifyPaymentRequestsSubscribers(uid);
      }
    }
  } catch {
    // Non-blocking if offline
  }
}

export function useEffectivePlan(): EffectivePlanResult {
  const {
    user: authUser,
    profile: authProfile,
    authStatus,
    isGuest,
    isAdmin: authIsAdmin,
    isSuperAdmin: authIsSuperAdmin,
    isExaminer: authIsExaminer,
    tokenClaims,
  } = useAuth();
  const { profile: observedProfile, loading: profileLoading, hasLiveSnapshot, error: profileError } = useUserProfile();
  const { config: plansConfig } = usePlansConfig();

  const rawUid = authUser?.uid;
  const currentUid = typeof rawUid === 'string' ? rawUid.trim() : '';
  // Profile data is not authorization for examiner access, and a render may
  // occur before the previous user's shared profile subscription is swapped.
  const profile = currentUid && observedProfile?.uid === currentUid ? observedProfile : null;
  const rawEmail = authUser?.email || profile?.email;
  const currentEmail = typeof rawEmail === 'string' ? rawEmail : undefined;

  const isAdminOrSuper = Boolean(authIsSuperAdmin || authIsAdmin);
  const prevLivePlanRef = useRef<{ uid: string; plan: PlanTier } | null>(null);

  const [, setPaymentTick] = useState(0);
  const [, setExpiryTick] = useState(0);

  useEffect(() => {
    if (!currentUid || isGuest || currentUid.startsWith('guest_')) {
      return;
    }

    const onUpdate = () => {
      setPaymentTick((t) => t + 1);
    };

    let entry = paymentRequestsRegistry.get(currentUid);
    if (!entry) {
      entry = {
        requests: [],
        serverTimeOffsetMs: 0,
        loading: true,
        subscribers: new Set(),
        unsub: null,
      };
      paymentRequestsRegistry.set(currentUid, entry);

      const q = query(collection(db, 'paymentRequests'), where('userId', '==', currentUid), limit(25));
      const unsub = onSnapshot(
        q,
        (snap) => {
          const cur = paymentRequestsRegistry.get(currentUid);
          if (!cur) return;
          cur.requests = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Record<string, any>),
          }));
          cur.loading = false;
          notifyPaymentRequestsSubscribers(currentUid);
        },
        () => {
          const cur = paymentRequestsRegistry.get(currentUid);
          if (!cur) return;
          cur.loading = false;
          notifyPaymentRequestsSubscribers(currentUid);
        }
      );
      entry.unsub = unsub;
    }

    entry.subscribers.add(onUpdate);

    return () => {
      const cur = paymentRequestsRegistry.get(currentUid);
      if (!cur) return;
      cur.subscribers.delete(onUpdate);
      if (cur.subscribers.size === 0 && cur.unsub) {
        cur.unsub();
        cur.unsub = null;
        paymentRequestsRegistry.delete(currentUid);
      }
    };
  }, [currentUid, isGuest]);

  const refreshPlanStatus = useCallback(async () => {
    if (!currentUid || isGuest || currentUid.startsWith('guest_')) return;
    clearPlanCache(currentUid);
    await Promise.all([
      forceRefreshUserProfile(currentUid),
      forceRefreshPaymentRequests(currentUid),
    ]);
    setExpiryTick((t) => t + 1);
  }, [currentUid, isGuest]);

  const activeTrial = useLivePlanTrial(authStatus === 'authenticated' ? currentUid : null);
  const paymentEntry = currentUid ? paymentRequestsRegistry.get(currentUid) : undefined;
  const nowMs = Date.now() + (paymentEntry?.serverTimeOffsetMs || 0);

  const rawProfile =
    profile && typeof profile === 'object' && !Array.isArray(profile)
      ? (profile as Record<string, any>)
      : null;
  const expCandidates = [
    parseExpiryMillis(rawProfile?.maxUntil),
    parseExpiryMillis(rawProfile?.plusUntil),
    parseExpiryMillis(rawProfile?.planExpiresAt),
    parseExpiryMillis(rawProfile?.premiumExpiresAt),
    parseExpiryMillis(rawProfile?.proUntil),
  ].filter((v): v is number => v !== null && v > nowMs);
  const nextExpiryMs = expCandidates.length > 0 ? Math.min(...expCandidates) : null;

  useEffect(() => {
    if (!nextExpiryMs) return;
    const msUntilExpiry = nextExpiryMs - (Date.now() + (paymentEntry?.serverTimeOffsetMs || 0));
    if (msUntilExpiry <= 0) return;
    const delay = Math.min(msUntilExpiry + 250, 24 * 60 * 60 * 1000);
    const timer = setTimeout(() => {
      setExpiryTick((t) => t + 1);
    }, delay);
    return () => clearTimeout(timer);
  }, [nextExpiryMs, paymentEntry?.serverTimeOffsetMs]);

  const baseline = resolveEffectivePlan({
    email: currentEmail,
    role: authIsExaminer ? 'examiner' : 'student',
    uid: currentUid,
    isGuest: Boolean(isGuest || (currentUid && currentUid.startsWith('guest_'))),
    plan: profile?.plan,
    planTier: rawProfile?.planTier,
    isPro: rawProfile?.isPro,
    isPlus: rawProfile?.isPlus,
    isMax: rawProfile?.isMax,
    isPremium: profile?.isPremium,
    proPlanId: rawProfile?.proPlanId,
    plusPlanId: rawProfile?.plusPlanId,
    maxPlanId: rawProfile?.maxPlanId,
    planStartedAt: rawProfile?.planStartedAt,
    updatedAt: profile?.updatedAt,
    proUntil: rawProfile?.proUntil,
    plusUntil: rawProfile?.plusUntil,
    maxUntil: rawProfile?.maxUntil,
    planExpiresAt: profile?.planExpiresAt,
    premiumExpiresAt: profile?.premiumExpiresAt,
    premiumSource: rawProfile?.premiumSource ?? null,
    pendingRequests: paymentEntry?.requests || [],
    plansConfig,
    nowMs,
    isSuperAdminClaim: isAdminOrSuper,
    isExaminer: Boolean(authIsExaminer),
    isCaptain: Boolean(authIsExaminer),
  });

  const resolved = activeTrial && planRank(activeTrial.tier) > planRank(baseline.plan)
    ? makeResult(activeTrial.tier, activeTrial.tier, 'personal', false, {
        ...baseline.planStatus,
        planTier: activeTrial.tier,
        isPaid: true,
        state: 'active',
        startMs: activeTrial.startedAt,
        expiryMs: activeTrial.expiresAt,
        planName: `${formatPlanLabel(activeTrial.tier)} trial`,
        daysLeft: Math.max(1, Math.ceil((activeTrial.expiresAt - nowMs) / 86_400_000)),
        expiryFormatted: new Intl.DateTimeFormat('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium' }).format(activeTrial.expiresAt),
        expiryDateTimeFormatted: new Intl.DateTimeFormat('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' }).format(activeTrial.expiresAt),
      })
    : baseline;

  const withRefresh: EffectivePlanResult = {
    ...resolved,
    activeTrial,
    paymentRequests: paymentEntry?.requests || [],
    refreshPlanStatus,
  };

  const isSignedInRealUser = Boolean(
    currentUid && !isGuest && !currentUid.startsWith('guest_')
  );

  const isWaitingForLiveProfile =
    authStatus === 'loading' ||
    (isSignedInRealUser && (!hasLiveSnapshot || profileLoading || !profile));

  const cachedBadge = !isGuest ? readCachedUserBadge(currentUid) : null;
  const liveBadgeTier: PlanTier = isAdminOrSuper ? 'max' : resolved.subscriptionPlan;
  const liveBadgeIsExaminer = Boolean(authIsExaminer);

  // If the user was previously verified as an Admin or Examiner in cache and tokenClaims haven't finished
  // verifying yet after a reload, hold the cached badge briefly so an admin whose Firestore doc says
  // plan='pro' never flashes "PRO" before their admin claim resolves.
  const isWaitingForElevatedClaims = Boolean(
    isSignedInRealUser &&
      !isWaitingForLiveProfile &&
      !tokenClaims?.verified &&
      cachedBadge &&
      (cachedBadge.isAdmin || cachedBadge.isExaminer)
  );

  useEffect(() => {
    if (!currentUid || isWaitingForLiveProfile) return;

    if (isSignedInRealUser) {
      if (authProfile?.uid === currentUid && authProfile?.plan) {
        warnIfPlanSourcesDisagree({
          uid: currentUid,
          livePlan: resolved.plan,
          sourceName: 'AuthContext profile',
          otherPlan: authProfile.plan,
        });
      }
      const optSnap = readOptimisticUserSnapshot(currentUid);
      if (optSnap?.plan) {
        warnIfPlanSourcesDisagree({
          uid: currentUid,
          livePlan: resolved.plan,
          sourceName: 'localStorage optimistic snapshot',
          otherPlan: optSnap.plan,
        });
      }
    }

    const prev = prevLivePlanRef.current;
    if (prev && prev.uid === currentUid && prev.plan !== resolved.plan) {
      clearPlanCache(currentUid);
      clearAllUserPlanCaches(currentUid);
      clearCachedUserMedia(currentUid);
      invalidatePublicProfileCache(currentUid);
    }
    prevLivePlanRef.current = { uid: currentUid, plan: resolved.plan };

    if (isSignedInRealUser && !isWaitingForElevatedClaims) {
      writeCachedUserBadge({
        uid: currentUid,
        planTier: activeTrial ? baseline.subscriptionPlan : liveBadgeTier,
        isAdmin: isAdminOrSuper,
        isExaminer: liveBadgeIsExaminer,
      });

      const mergedMediaSubject = {
        ...(rawProfile || {}),
        uid: currentUid,
        plan: resolved.subscriptionPlan,
        planTier: resolved.subscriptionPlan,
      };
      const eligibleForCustomMedia = canUseCustomMedia(mergedMediaSubject, {
        planTier: liveBadgeTier,
        isAdmin: isAdminOrSuper,
        isGuest: Boolean(isGuest),
      });
      const resolvedAvatar = getAvatar(mergedMediaSubject, {
        planTier: liveBadgeTier,
        isAdmin: isAdminOrSuper,
        isGuest: Boolean(isGuest),
      });
      const resolvedBanner = getBanner(mergedMediaSubject, {
        planTier: liveBadgeTier,
        isAdmin: isAdminOrSuper,
        isGuest: Boolean(isGuest),
      });
      writeCachedUserMedia({
        uid: currentUid,
        canUseCustom: eligibleForCustomMedia,
        avatarUrl: eligibleForCustomMedia ? resolvedAvatar.url : null,
        bannerUrl: eligibleForCustomMedia ? resolvedBanner.url : null,
      });
    }
  }, [
    currentUid,
    isGuest,
    isSignedInRealUser,
    isWaitingForLiveProfile,
    isWaitingForElevatedClaims,
    resolved.plan,
    resolved.subscriptionPlan,
    liveBadgeTier,
    isAdminOrSuper,
    liveBadgeIsExaminer,
    activeTrial,
    baseline.subscriptionPlan,
    authProfile?.uid,
    authProfile?.plan,
    rawProfile,
  ]);

  if (!activeTrial && profileError && isSignedInRealUser && (!hasLiveSnapshot || !profile) && !isAdminOrSuper) {
    return {
      ...withRefresh,
      isPro: false,
      isPlus: false,
      isMax: false,
      isPaid: false,
      isUnlimited: false,
      isSuperAdmin: false,
      plusAndAbove: false,
      source: 'none',
      plan: 'free',
      planTier: 'free',
      subscriptionPlan: 'free',
      planLabel: '',
      crewPlanTier: 'free',
      loading: false,
      planLoaded: false,
      status: 'error',
      error: profileError?.message || 'Failed to resolve plan',
      hasAtLeast: (req: PlanTier) => req === 'free',
      badgeState: cachedBadge ? 'cached' : 'loading',
      badgePlanTier: cachedBadge ? cachedBadge.planTier : null,
      badgeIsAdmin: cachedBadge ? cachedBadge.isAdmin : false,
      badgeIsExaminer: cachedBadge ? cachedBadge.isExaminer : false,
    };
  }

  if (isWaitingForLiveProfile && !activeTrial) {
    return {
      ...withRefresh,
      isPro: false,
      isPlus: false,
      isMax: false,
      isPaid: false,
      isUnlimited: false,
      isSuperAdmin: false,
      plusAndAbove: false,
      source: 'none',
      plan: 'free',
      planTier: 'free',
      subscriptionPlan: 'free',
      planLabel: '',
      crewPlanTier: 'free',
      loading: true,
      planLoaded: false,
      status: 'loading',
      error: null,
      hasAtLeast: (req: PlanTier) => req === 'free',
      badgeState: cachedBadge ? 'cached' : 'loading',
      badgePlanTier: cachedBadge ? cachedBadge.planTier : null,
      badgeIsAdmin: cachedBadge ? cachedBadge.isAdmin : false,
      badgeIsExaminer: cachedBadge ? cachedBadge.isExaminer : false,
    };
  }

  const finalBadgeState: EffectivePlanResult['badgeState'] = isWaitingForElevatedClaims
    ? 'cached'
    : 'ready';
  const finalBadgePlanTier: PlanTier = isWaitingForElevatedClaims && cachedBadge
    ? cachedBadge.planTier
    : liveBadgeTier;
  const finalBadgeIsAdmin = isWaitingForElevatedClaims && cachedBadge
    ? cachedBadge.isAdmin
    : isAdminOrSuper;
  const finalBadgeIsExaminer = isWaitingForElevatedClaims && cachedBadge
    ? cachedBadge.isExaminer
    : liveBadgeIsExaminer;

  const enrichedResult: EffectivePlanResult = {
    ...withRefresh,
    badgeState: finalBadgeState,
    badgePlanTier: finalBadgePlanTier,
    badgeIsAdmin: finalBadgeIsAdmin,
    badgeIsExaminer: finalBadgeIsExaminer,
  };

  if (isAdminOrSuper) {
    if (currentUid) planMemoryCache.set(currentUid, enrichedResult);
    return enrichedResult;
  }

  if (profileError && !activeTrial) {
    return {
      ...enrichedResult,
      loading: false,
      planLoaded: false,
      status: 'error',
      error: profileError?.message || 'Failed to resolve plan',
    };
  }

  if (currentUid) {
    planMemoryCache.set(currentUid, enrichedResult);
  }

  return enrichedResult;
}

export default useEffectivePlan;

import { doc, collection, setDoc, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '@/lib/firebase';
import { getBearerToken, getStoredGuestSessionToken } from '@/lib/api';
import { getPKTDateKey } from '@/hooks/usePKTDate';
import {
  DAILY_TEST_LIMITS,
  FREE_DAILY_TESTS,
  getDailyTestLimitForPlan,
} from '@/constants/limits';
import { normalizePlanTier, type PlanTier } from '@/lib/planTier';

export { DAILY_TEST_LIMITS, FREE_DAILY_TESTS, getDailyTestLimitForPlan };

const LOCAL_DAILY_TESTS_PREFIX = 'boardly_daily_tests_v1:';

export function getLocalDailyTestsUsed(uid?: string | null, dateKey: string = getPKTDateKey()): number {
  if (!uid || typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(`${LOCAL_DAILY_TESTS_PREFIX}${uid}:${dateKey}`);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function syncLocalDailyTestsUsed(
  uid: string | null | undefined,
  count: number,
  dateKey: string = getPKTDateKey()
): number {
  const safeCount = Math.max(0, Math.floor(Number(count) || 0));
  if (!uid || typeof window === 'undefined') return safeCount;
  try {
    const existing = getLocalDailyTestsUsed(uid, dateKey);
    const merged = Math.max(existing, safeCount);
    localStorage.setItem(`${LOCAL_DAILY_TESTS_PREFIX}${uid}:${dateKey}`, String(merged));
    return merged;
  } catch {
    return safeCount;
  }
}

function storeServerDailyTestsUsed(uid: string, count: number, dateKey: string): void {
  if (typeof window === 'undefined' || !Number.isFinite(count)) return;
  try { localStorage.setItem(`${LOCAL_DAILY_TESTS_PREFIX}${uid}:${dateKey}`, String(Math.max(0, Math.floor(count)))); } catch { /* local storage is optional; the server remains authoritative */ }
}

export interface StartTestSessionResult {
  attemptId: string;
  testsStarted?: number;
  limit?: number;
  blocked?: boolean;
  dateKey?: string;
}

export interface ServerDailyUsage {
  ok: boolean;
  uid: string;
  dateKey: string;
  timezone: string;
  testsStarted: number;
  practiceAttempts: number;
  questionsUsed: number;
  questionsSolved: number;
  aiTutorTokens: number;
  limit: number;
}

export class DailyTestLimitError extends Error {
  code = 'DAILY_TESTS_LIMIT_EXCEEDED';
  testsUsed: number;
  limit: number;
  planTier: PlanTier;

  constructor(
    testsUsed: number,
    limit: number = FREE_DAILY_TESTS,
    planTier: PlanTier = 'free'
  ) {
    const upgradeHint =
      planTier === 'free'
        ? `Upgrade to Pro (${DAILY_TEST_LIMITS.pro}/day), Plus (${DAILY_TEST_LIMITS.plus}/day), or Max (${DAILY_TEST_LIMITS.max}/day) for more daily tests.`
        : planTier === 'pro'
          ? `Upgrade to Plus (${DAILY_TEST_LIMITS.plus}/day) or Max (${DAILY_TEST_LIMITS.max}/day) for higher daily limits.`
          : planTier === 'plus'
            ? `Upgrade to Max (${DAILY_TEST_LIMITS.max}/day) for higher daily limits.`
            : 'Your daily test quota resets at midnight PKT.';
    super(`Daily test limit reached (${testsUsed}/${limit} tests). ${upgradeHint}`);
    this.name = 'DailyTestLimitError';
    this.testsUsed = testsUsed;
    this.limit = limit;
    this.planTier = planTier;
  }
}

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const token = await getBearerToken(false);
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const guestToken = getStoredGuestSessionToken();
  if (guestToken && !auth.currentUser) {
    headers['X-Guest-Session'] = guestToken;
  }
  return headers;
}

export async function fetchDailyUsageFromServer(uid?: string): Promise<ServerDailyUsage | null> {
  try {
    const headers = await buildAuthHeaders();
    const qs = uid ? `?uid=${encodeURIComponent(uid)}` : '';
    const res = await fetch(`/api/usage/daily${qs}`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as ServerDailyUsage;
    if (uid && data && typeof data.testsStarted === 'number') {
      storeServerDailyTestsUsed(uid, data.testsStarted, data.dateKey || getPKTDateKey());
    }
    return data;
  } catch {
    return null;
  }
}

export async function recordDailyUsageOnServer(params: {
  uid?: string;
  practiceAttemptsDelta?: number;
  questionsSolvedDelta?: number;
  aiTutorTokensDelta?: number;
}): Promise<ServerDailyUsage | null> {
  try {
    const headers = await buildAuthHeaders();
    const res = await fetch('/api/usage/daily/record', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(params),
    });
    if (!res.ok) return null;
    return (await res.json()) as ServerDailyUsage;
  } catch {
    return null;
  }
}

export async function cleanupHealthcheckDailyUsage(uid: string): Promise<void> {
  if (!uid || !uid.startsWith('hc_dummy_')) return;
  try {
    const headers = await buildAuthHeaders();
    await fetch('/api/usage/daily/cleanup-healthcheck', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ uid, dateKey: getPKTDateKey() }),
    });
  } catch {
    // ignore cleanup failure
  }
}

/**
 * Starts a test session and enforces real per-tier daily limits from BOARDLY_PLANS:
 * Free: 10/day · Pro: 30/day · Plus: 60/day · Max: 120/day (resets midnight PKT).
 * Only SuperAdmin (or healthcheck verification) bypasses the cap.
 */
export async function startTestSessionWithLimit(params: {
  uid: string;
  userEmail?: string | null;
  userRole?: string | null;
  planTier?: PlanTier | string | null;
  isSuperAdmin?: boolean;
  /** Legacy flag retained for AdminHealthPage verification; paid tiers use concrete planTier caps */
  isUnlimited?: boolean;
  attemptPayload: Record<string, unknown>;
  customAttemptId?: string;
  skipAttemptDocWrite?: boolean;
  deferUntilReady?: boolean;
}): Promise<StartTestSessionResult> {
  const {
    uid,
    planTier,
    isUnlimited,
    attemptPayload,
    customAttemptId,
    skipAttemptDocWrite,
    deferUntilReady,
  } = params;
  const dateKey = getPKTDateKey();
  const isHealthcheck = Boolean(attemptPayload?.healthcheck);

  const resolvedTier: PlanTier = planTier
    ? normalizePlanTier(planTier)
    : isUnlimited
      ? 'pro'
      : 'free';
  const tierDailyLimit = getDailyTestLimitForPlan(resolvedTier);

  // Server verifies the actual plan and enforces the quota atomically.
  // Only an authenticated super-admin test fixture can request an unlimited healthcheck.
  const serverBypass = isHealthcheck && Boolean(isUnlimited);

  const attemptRef = customAttemptId
    ? doc(db, 'attempts', customAttemptId)
    : doc(collection(db, 'attempts'));
  const attemptId = attemptRef.id;

  const headers = await buildAuthHeaders();
  if (deferUntilReady && !isHealthcheck && !skipAttemptDocWrite) {
    const preparing = { ...attemptPayload, id: attemptId, userId: uid, uid, quotaPending: true };
    if (auth.currentUser?.uid === uid && !uid.startsWith('guest_')) {
      await setDoc(attemptRef, { ...preparing, createdAt: serverTimestamp() });
    } else {
      const response = await fetch('/api/auth/guest/attempts', {
        method: 'POST', credentials: 'include', headers,
        body: JSON.stringify({ action: 'start', attempt: { ...preparing, createdAt: new Date().toISOString() } }),
      });
      if (!response.ok) throw new Error('Unable to prepare your test. Please try again.');
    }
    return { attemptId, dateKey };
  }
  const res = await fetch('/api/usage/daily/start-test', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({
      uid,
      ...(isHealthcheck ? { isUnlimited: serverBypass } : {}),
      customAttemptId: attemptId,
      dateKey,
      healthcheck: isHealthcheck,
    }),
  });

  const data = await res.json().catch(() => ({}));

  if (
    res.status === 429 ||
    data?.code === 'DAILY_TESTS_LIMIT_EXCEEDED' ||
    data?.blocked === true
  ) {
    const used = Number(data?.testsStarted ?? tierDailyLimit);
    const limit = Number(data?.limit ?? tierDailyLimit);
    if (!isHealthcheck) {
      storeServerDailyTestsUsed(uid, used, String(data?.dateKey || dateKey));
    }
    throw new DailyTestLimitError(used, limit, resolvedTier);
  }

  if (!res.ok) {
    console.error(`[API Error] POST /api/usage/daily/start-test -> HTTP ${res.status}:`, data);
    if (res.status === 401 && (uid.startsWith('guest_') || !auth.currentUser)) {
      throw new Error(
        data?.error && !/^(unauthorized|authentication required)$/i.test(String(data.error).trim())
          ? data.error
          : 'Your guest session expired, please choose your username again.'
      );
    }
    throw new Error(data?.error || `Failed to verify daily test limit (HTTP ${res.status}).`);
  }

  const resolvedAttemptId = String(data?.attemptId || attemptId);
  const serverStarted = Number(data?.testsStarted ?? 0);
  const serverDateKey = String(data?.dateKey || dateKey);
  const effectiveTestsStarted = serverStarted;
  if (!isHealthcheck) storeServerDailyTestsUsed(uid, serverStarted, serverDateKey);

  // Create the student's attempt document:
  // - Registered Firebase users: in Firestore `attempts/{attemptId}`
  // - Guest users: on the server in D1 `guest_accounts.attempts_json` via `/api/auth/guest/attempts`
  if (
    !isHealthcheck &&
    !skipAttemptDocWrite &&
    auth.currentUser &&
    auth.currentUser.uid === uid &&
    !uid.startsWith('guest_')
  ) {
    const finalAttemptPayload = {
      ...attemptPayload,
      id: resolvedAttemptId,
      userId: uid,
      uid,
      createdAt: serverTimestamp(),
    };
    await setDoc(attemptRef, finalAttemptPayload);
  } else if (!isHealthcheck && !skipAttemptDocWrite && (uid.startsWith('guest_') || !auth.currentUser)) {
    const guestAttemptPayload = {
      ...attemptPayload,
      id: resolvedAttemptId,
      userId: uid,
      uid,
      createdAt: new Date().toISOString(),
    };
    const guestSaveRes = await fetch('/api/auth/guest/attempts', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        action: 'start',
        attempt: guestAttemptPayload,
      }),
    });
    if (!guestSaveRes.ok) {
      const errBody = await guestSaveRes.json().catch(() => ({}));
      console.error(`[API Error] POST /api/auth/guest/attempts -> HTTP ${guestSaveRes.status}:`, errBody);
      throw new Error(
        errBody?.error || 'Your guest session expired, please choose your username again.'
      );
    }
  }

  return {
    attemptId: resolvedAttemptId,
    testsStarted: effectiveTestsStarted,
    limit: Number(data?.limit ?? tierDailyLimit),
    blocked: false,
    dateKey: String(data?.dateKey || dateKey),
  };
}

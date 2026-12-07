import type { PlanTier } from '@/lib/planTier';

export const PLAN_BADGE_CACHE_KEY = 'boardly_plan_badge_cache_v1';
const LAST_KNOWN_UID_KEY = 'boardly_last_known_uid_v2';
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface CachedUserBadgeState {
  uid: string;
  planTier: PlanTier;
  isAdmin: boolean;
  isExaminer: boolean;
  updatedAt: number;
}

function isValidPlanTier(value: unknown): value is PlanTier {
  return value === 'free' || value === 'pro' || value === 'plus' || value === 'max';
}

/**
 * Reads the last known plan/badge state for the signed-in user from localStorage.
 * - Never returns a default tier (returns null when missing, expired, invalid, or mismatched UID).
 * - Safe to call synchronously during first render before Firestore arrives.
 */
export function readCachedUserBadge(expectedUid?: string | null): CachedUserBadgeState | null {
  if (typeof window === 'undefined') return null;
  try {
    const cleanExpectedUid = typeof expectedUid === 'string' ? expectedUid.trim() : '';
    if (cleanExpectedUid.startsWith('guest_')) return null;

    if (!cleanExpectedUid) {
      const isAuthFlag = window.localStorage.getItem('boardly_user_authenticated') === 'true';
      if (!isAuthFlag) return null;
    }

    const raw = window.localStorage.getItem(PLAN_BADGE_CACHE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Partial<CachedUserBadgeState> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

    const cachedUid = typeof parsed.uid === 'string' ? parsed.uid.trim() : '';
    if (!cachedUid || cachedUid.startsWith('guest_')) return null;

    if (cleanExpectedUid && cachedUid !== cleanExpectedUid) {
      return null;
    }

    if (!cleanExpectedUid) {
      const lastKnownUid = window.localStorage.getItem(LAST_KNOWN_UID_KEY)?.trim();
      if (lastKnownUid && cachedUid !== lastKnownUid) {
        return null;
      }
    }

    if (!isValidPlanTier(parsed.planTier)) {
      return null;
    }

    const updatedAt = typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
      ? parsed.updatedAt
      : 0;
    if (updatedAt > 0 && Date.now() - updatedAt > CACHE_TTL_MS) {
      window.localStorage.removeItem(PLAN_BADGE_CACHE_KEY);
      return null;
    }

    return {
      uid: cachedUid,
      planTier: parsed.planTier,
      isAdmin: parsed.isAdmin === true,
      isExaminer: parsed.isExaminer === true,
      updatedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Persists the user's authoritative plan/badge state to localStorage once Firestore arrives.
 */
export function writeCachedUserBadge(
  entry: Omit<CachedUserBadgeState, 'updatedAt'>
): void {
  if (typeof window === 'undefined') return;
  const cleanUid = typeof entry?.uid === 'string' ? entry.uid.trim() : '';
  if (!cleanUid || cleanUid.startsWith('guest_')) return;
  if (!isValidPlanTier(entry.planTier)) return;

  try {
    const record: CachedUserBadgeState = {
      uid: cleanUid,
      planTier: entry.planTier,
      isAdmin: entry.isAdmin === true,
      isExaminer: entry.isExaminer === true,
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(PLAN_BADGE_CACHE_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/**
 * Clears the cached plan/badge state (must be called on logout).
 */
export function clearCachedUserBadge(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PLAN_BADGE_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
}

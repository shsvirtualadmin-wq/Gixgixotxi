/**
 * ============================================================================
 * BOARDLY INSTANT SWR CACHE, EARLY FETCH CONSUMER & TAB PREFETCHER
 * ============================================================================
 * Provides:
 * 1. Two-tier (Memory + localStorage) Stale-While-Revalidate cache so visited
 *    tabs and cold starts render cached content in 0ms while refreshing quietly
 *    in the background.
 * 2. In-flight request deduplication so identical requests never fire twice.
 * 3. Optimistic Last-Known User & Wallet snapshot so the app shell, top bar
 *    avatar/frame, and Koban balance render on frame 1 without layout shift or
 *    waiting on Firebase Auth handshake.
 * 4. Early HTML parallel fetch consumer (`window.__BOARDLY_EARLY_POSTS__`)
 *    started in `index.html` before the React bundle finishes downloading.
 */

import { clearCachedUserBadge, PLAN_BADGE_CACHE_KEY } from '@/lib/planBadgeCache';
import { clearCachedUserMedia } from '@/lib/userMedia';

export interface SwrEntry<T> {
  data: T;
  updatedAt: number;
}

const MEMORY_CACHE = new Map<string, SwrEntry<any>>();
const IN_FLIGHT = new Map<string, Promise<any>>();
const LS_PREFIX = 'boardly_swr_v2:';
const LAST_KNOWN_USER_KEY_LEGACY = 'boardly_last_known_user_v1';
const LAST_KNOWN_WALLET_KEY_LEGACY = 'boardly_last_known_wallet_v1';
const LAST_KNOWN_UID_KEY = 'boardly_last_known_uid_v2';
const getUserSnapshotKey = (uid: string) => `boardly_last_known_user_v2_${uid}`;
const getWalletSnapshotKey = (uid: string) => `boardly_last_known_wallet_v2_${uid}`;

export interface OptimisticUserSnapshot {
  uid: string;
  email: string;
  displayName: string | null;
  username?: string | null;
  shortId?: string;
  role: 'student' | 'teacher' | 'admin' | 'superadmin' | 'crew' | 'captain' | 'ambassador';
  customRole?: string | null;
  plan: 'free' | 'pro' | 'plus' | 'max' | 'premium';
  isGuest?: boolean;
  avatar?: string | null;
  frame?: string | null;
  proBadge?: string | null;
  streak?: number;
  targetUniversity?: string;
  updatedAt: number;
}

export interface OptimisticWalletSnapshot {
  uid: string;
  balance: number;
  owned?: string[];
  equipped: {
    effect: string | null;
    frame: string | null;
    nameplate: string | null;
    avatar: string | null;
    banner: string | null;
  };
  updatedAt: number;
}

/**
 * Reads a cached SWR entry from memory first (0ms), falling back to localStorage.
 */
export function readSwrCache<T>(key: string, maxAgeMs = 24 * 60 * 60 * 1000): SwrEntry<T> | null {
  const mem = MEMORY_CACHE.get(key);
  if (mem) {
    if (Date.now() - mem.updatedAt <= maxAgeMs) {
      return mem as SwrEntry<T>;
    }
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${LS_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SwrEntry<T>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.updatedAt !== 'number') {
      return null;
    }
    if (Date.now() - parsed.updatedAt > maxAgeMs) {
      window.localStorage.removeItem(`${LS_PREFIX}${key}`);
      return null;
    }
    MEMORY_CACHE.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Writes data to both the in-memory map and localStorage (if serializable and reasonably sized).
 */
export function writeSwrCache<T>(key: string, data: T, persistToStorage = true): void {
  const entry: SwrEntry<T> = {
    data,
    updatedAt: Date.now(),
  };
  MEMORY_CACHE.set(key, entry);
  if (!persistToStorage || typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(entry);
    // Keep individual localStorage entries under 180KB so we never hit quota limits
    if (serialized.length <= 180_000) {
      window.localStorage.setItem(`${LS_PREFIX}${key}`, serialized);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function invalidateSwrCache(keyPrefix?: string): void {
  if (!keyPrefix) {
    MEMORY_CACHE.clear();
    return;
  }
  for (const k of Array.from(MEMORY_CACHE.keys())) {
    if (k.startsWith(keyPrefix)) {
      MEMORY_CACHE.delete(k);
    }
  }
  if (typeof window !== 'undefined') {
    try {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(`${LS_PREFIX}${keyPrefix}`)) {
          window.localStorage.removeItem(k);
        }
      }
    } catch {
      // Ignore
    }
  }
}

/**
 * Deduplicates concurrent in-flight promises sharing the same key.
 */
export function dedupeInFlight<T>(key: string, factory: () => Promise<T>): Promise<T> {
  const existing = IN_FLIGHT.get(key);
  if (existing) {
    return existing as Promise<T>;
  }
  const p = factory().finally(() => {
    IN_FLIGHT.delete(key);
  });
  IN_FLIGHT.set(key, p);
  return p;
}

/**
 * Optimistic user snapshot helpers keyed strictly by user ID so accounts never leak
 * stale plan or identity metadata across logins or plan changes.
 */
export function readOptimisticUserSnapshot(expectedUid?: string | null): OptimisticUserSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const isAuthFlag = window.localStorage.getItem('boardly_user_authenticated') === 'true';
    const hasGuestToken = Boolean(window.localStorage.getItem('boardly_guest_session_token'));
    if (!isAuthFlag && !hasGuestToken) return null;

    // Remove legacy unkeyed snapshot so it can never serve stale pre-upgrade plans
    try {
      window.localStorage.removeItem(LAST_KNOWN_USER_KEY_LEGACY);
    } catch {
      // Ignore
    }

    const targetUid = expectedUid || window.localStorage.getItem(LAST_KNOWN_UID_KEY);
    if (!targetUid) return null;
    const raw = window.localStorage.getItem(getUserSnapshotKey(targetUid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OptimisticUserSnapshot;
    if (!parsed || !parsed.uid || parsed.uid !== targetUid) return null;
    // Expire optimistic snapshot after 14 days of inactivity
    if (Date.now() - (parsed.updatedAt || 0) > 14 * 24 * 60 * 60 * 1000) {
      window.localStorage.removeItem(getUserSnapshotKey(targetUid));
      return null;
    }
    // SECURITY: Never restore admin or superadmin from localStorage. Roles come ONLY from verified ID token claims.
    const safeRole =
      parsed.role === 'captain' ||
      parsed.role === 'crew' ||
      parsed.role === 'ambassador' ||
      parsed.role === 'teacher'
        ? parsed.role
        : 'student';
    const cleanDisplay =
      typeof parsed.displayName === 'string' &&
      parsed.displayName.trim() &&
      parsed.displayName.trim() !== 'Student'
        ? parsed.displayName.trim()
        : null;
    const safePlan: OptimisticUserSnapshot['plan'] =
      parsed.plan === 'max' || parsed.plan === 'plus' || parsed.plan === 'pro' || parsed.plan === 'free'
        ? parsed.plan
        : 'free';
    return {
      ...parsed,
      displayName: cleanDisplay,
      role: safeRole,
      plan: safePlan,
    };
  } catch {
    return null;
  }
}

export function writeOptimisticUserSnapshot(snapshot: Omit<OptimisticUserSnapshot, 'updatedAt'>): void {
  if (typeof window === 'undefined' || !snapshot?.uid) return;
  try {
    const safeRole =
      snapshot.role === 'captain' ||
      snapshot.role === 'crew' ||
      snapshot.role === 'ambassador' ||
      snapshot.role === 'teacher'
        ? snapshot.role
        : 'student';
    const cleanDisplay =
      typeof snapshot.displayName === 'string' &&
      snapshot.displayName.trim() &&
      snapshot.displayName.trim() !== 'Student'
        ? snapshot.displayName.trim()
        : null;
    const safePlan: OptimisticUserSnapshot['plan'] =
      snapshot.plan === 'max' ||
      snapshot.plan === 'plus' ||
      snapshot.plan === 'pro' ||
      snapshot.plan === 'free'
        ? snapshot.plan
        : snapshot.plan === 'premium'
        ? 'pro'
        : 'free';
    const record: OptimisticUserSnapshot = {
      ...snapshot,
      displayName: cleanDisplay,
      role: safeRole,
      plan: safePlan,
      updatedAt: Date.now(),
    };
    window.localStorage.removeItem(LAST_KNOWN_USER_KEY_LEGACY);
    window.localStorage.setItem(LAST_KNOWN_UID_KEY, snapshot.uid);
    window.localStorage.setItem(getUserSnapshotKey(snapshot.uid), JSON.stringify(record));
    window.localStorage.setItem('boardly_user_authenticated', 'true');
  } catch {
    // Ignore storage errors
  }
}

export function clearOptimisticUserSnapshot(uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LAST_KNOWN_USER_KEY_LEGACY);
    window.localStorage.removeItem(LAST_KNOWN_WALLET_KEY_LEGACY);
    const activeUid = uid || window.localStorage.getItem(LAST_KNOWN_UID_KEY);
    if (activeUid) {
      window.localStorage.removeItem(getUserSnapshotKey(activeUid));
      window.localStorage.removeItem(getWalletSnapshotKey(activeUid));
    }
    if (!uid) {
      window.localStorage.removeItem(LAST_KNOWN_UID_KEY);
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i);
        if (
          k &&
          (k.startsWith('boardly_last_known_user_v2_') ||
            k.startsWith('boardly_last_known_wallet_v2_'))
        ) {
          window.localStorage.removeItem(k);
        }
      }
    }
  } catch {
    // Ignore
  }
}

export interface UserBadgePlanCache {
  uid: string;
  plan?: 'free' | 'pro' | 'plus' | 'max' | 'premium';
  equippedPlusBadge?: number | null;
  plusVisible?: boolean;
  equippedProBadge?: string | null;
  proVisible?: boolean;
  updatedAt: number;
}

const getUserBadgeCacheKey = (uid: string) => `boardly_user_badge_cache_v1_${uid}`;

export function readUserBadgeCache(uid?: string | null): UserBadgePlanCache | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(getUserBadgeCacheKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserBadgePlanCache;
    if (!parsed || parsed.uid !== uid) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeUserBadgeCache(
  uid: string | null | undefined,
  patch: Partial<Omit<UserBadgePlanCache, 'uid' | 'updatedAt'>>
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const existing = readUserBadgeCache(uid);
    const next: UserBadgePlanCache = {
      ...(existing || {}),
      ...patch,
      uid,
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(getUserBadgeCacheKey(uid), JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearUserBadgeCache(uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    clearCachedUserBadge();
    if (uid) {
      window.localStorage.removeItem(getUserBadgeCacheKey(uid));
      return;
    }
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('boardly_user_badge_cache_v1_')) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore
  }
}

/**
 * Invalidates all plan/profile/badge caches across localStorage, sessionStorage, and in-memory SWR
 * for a specific user (on plan change) or globally (on logout).
 */
export function clearAllUserPlanCaches(uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    clearOptimisticUserSnapshot(uid);
    clearUserBadgeCache(uid);
    clearCachedUserMedia(uid);
    const lsKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (uid) {
        if (
          k === `cached_profile_${uid}` ||
          k === `boardly_user_profile_${uid}` ||
          k === `boardly_plan_cache_${uid}` ||
          k === `boardly_plus_badge_v1_${uid}` ||
          k === `boardly_plus_badge_v2_${uid}` ||
          k === `boardly_pro_badge_v1_${uid}` ||
          k === `boardly_user_badge_cache_v1_${uid}` ||
          k === 'boardly_plus_badge_v1' ||
          k === 'boardly_plus_badge_v2' ||
          k === 'boardly_pro_badge_v1'
        ) {
          lsKeys.push(k);
        }
      } else if (
        k.startsWith('cached_profile_') ||
        k.startsWith('boardly_user_profile_') ||
        k.startsWith('boardly_plan_cache_') ||
        k.startsWith('boardly_plus_badge_') ||
        k.startsWith('boardly_pro_badge_') ||
        k.startsWith('boardly_user_badge_cache_') ||
        k.startsWith('boardly_last_known_user_') ||
        k.startsWith('boardly_last_known_wallet_') ||
        k === PLAN_BADGE_CACHE_KEY ||
        k === LAST_KNOWN_UID_KEY
      ) {
        lsKeys.push(k);
      }
    }
    lsKeys.forEach((k) => window.localStorage.removeItem(k));

    const ssKeys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const sk = window.sessionStorage.key(i);
      if (!sk) continue;
      if (
        sk.includes('plan') ||
        sk.includes('badge') ||
        sk.startsWith('cached_profile_') ||
        sk.startsWith('boardly_user_profile_')
      ) {
        if (!uid || sk.includes(uid) || !sk.includes('_')) {
          ssKeys.push(sk);
        }
      }
    }
    ssKeys.forEach((sk) => window.sessionStorage.removeItem(sk));
  } catch {
    // Ignore storage cleanup errors
  }

  invalidateSwrCache('profile');
  invalidateSwrCache('commons');
}

/**
 * Optimistic Wallet / Koban Balance helpers keyed by user ID so the top-bar balance chip
 * never leaks across accounts or shifts width on startup.
 */
export function readOptimisticWalletSnapshot(uid?: string | null): OptimisticWalletSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const targetUid = uid || window.localStorage.getItem(LAST_KNOWN_UID_KEY);
    if (!targetUid) return null;
    const raw =
      window.localStorage.getItem(getWalletSnapshotKey(targetUid)) ||
      window.localStorage.getItem(LAST_KNOWN_WALLET_KEY_LEGACY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OptimisticWalletSnapshot;
    if (!parsed || typeof parsed.balance !== 'number') return null;
    if (parsed.uid && parsed.uid !== targetUid) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeOptimisticWalletSnapshot(snapshot: Omit<OptimisticWalletSnapshot, 'updatedAt'>): void {
  if (typeof window === 'undefined' || !snapshot?.uid) return;
  try {
    const record: OptimisticWalletSnapshot = {
      ...snapshot,
      updatedAt: Date.now(),
    };
    window.localStorage.removeItem(LAST_KNOWN_WALLET_KEY_LEGACY);
    window.localStorage.setItem(getWalletSnapshotKey(snapshot.uid), JSON.stringify(record));
  } catch {
    // Ignore
  }
}

/**
 * Keep the guest's optimistic wallet available under the newly registered UID
 * while the server-backed account finishes hydrating.
 */
export function carryOptimisticWalletSnapshot(
  nextUid: string,
  previous: OptimisticWalletSnapshot,
  equipped: Partial<OptimisticWalletSnapshot['equipped']>
): void {
  writeOptimisticWalletSnapshot({
    uid: nextUid,
    balance: previous.balance,
    equipped: { ...previous.equipped, ...equipped },
    owned: previous.owned,
  });
}

/**
 * Consumes the early `/api/posts` promise kicked off inline in `index.html`
 * before the main JS bundle finished parsing.
 */
export function consumeEarlyPostsFetch(): Promise<Record<string, any> | null> | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    __BOARDLY_EARLY_POSTS__?: Promise<Record<string, any> | null> | null;
  };
  const promise = win.__BOARDLY_EARLY_POSTS__ || null;
  if (promise) {
    win.__BOARDLY_EARLY_POSTS__ = null;
  }
  return promise;
}

/**
 * Consumes the early `/api/universities` promise kicked off inline in `index.html`.
 */
export function consumeEarlyUniversitiesFetch(): Promise<Record<string, any> | null> | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    __BOARDLY_EARLY_UNIVERSITIES__?: Promise<Record<string, any> | null> | null;
  };
  const promise = win.__BOARDLY_EARLY_UNIVERSITIES__ || null;
  if (promise) {
    win.__BOARDLY_EARLY_UNIVERSITIES__ = null;
  }
  return promise;
}

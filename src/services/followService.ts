import { loadProfileFollowCounts } from '@/utils/profileFollowCounts';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp,
  query,
  where,
  limit,
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import {
  notifyUserOfNewFollower,
  updateNotificationStoreFollowingIds,
} from '@/services/notificationService';
import {
  getPublicProfiles,
  invalidatePublicProfileCache,
  type PublicProfile,
} from '@/services/publicProfileService';
import { resolveCosmeticItemId } from '@/components/ui/BoardlyAvatar';
import { sanitizeCustomMediaUrl } from '@/lib/userMedia';

export interface FollowUserSummary {
  uid: string;
  displayName: string;
  username?: string | null;
  avatar?: string | null;
  avatarKey?: string | null;
  avatarVariant?: string | null;
  avatarUrl?: string | null;
  avatar_url?: string | null;
  customAvatarUrl?: string | null;
  photoURL?: string | null;
  equippedAvatar?: string | null;
  frame?: string | null;
  equippedFrame?: string | null;
  nameplate?: string | null;
  banner?: string | null;
  level?: number;
  role?: string;
  customRole?: string | null;
  plan?: string | null;
  planTier?: string | null;
  isPro?: boolean;
  isPlus?: boolean;
  isMax?: boolean;
  isPremium?: boolean;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
  plusBadge?: number | null;
  plus_badge_id?: number | null;
  plus_badge_design?: number | null;
  plus_badge_visible?: boolean;
  proBadge?: string | null;
  proBadgeDesign?: string | null;
  proBadgeVisible?: boolean;
  followedAt?: number;
  targetUniversity?: string | null;
  board?: string | null;
  shortId?: string;
  badges?: string[];
}

export interface CanonicalFollowListResult {
  ids: string[];
  total: number;
  users: FollowUserSummary[];
}

// Fast in-memory cache for isFollowing status & user's following IDs
const isFollowingMemoryCache = new Map<string, { following: boolean; ts: number }>();
// Synchronous memory + localStorage cache for user's following list
const followingIdsMemoryCache = new Map<string, { ids: string[]; ts: number; coverage: number }>();
const followingCacheGeneration = new Map<string, symbol>();
let followingCacheEpoch = Symbol();

function captureFollowingCache(userId: string): () => boolean {
  const epoch = followingCacheEpoch;
  const generation = followingCacheGeneration.get(userId);
  return () =>
    followingCacheEpoch === epoch && followingCacheGeneration.get(userId) === generation;
}
// Shared canonical follow query cache + in-flight promise deduplication so count & modal list share the exact same query
const canonicalFollowListCache = new Map<string, { result: CanonicalFollowListResult; ts: number }>();
const canonicalFollowInFlight = new Map<string, Promise<CanonicalFollowListResult>>();
const FOLLOW_CACHE_TTL_MS = 60_000;
const CANONICAL_FOLLOW_CACHE_TTL_MS = 30_000;
const FOLLOWING_IDS_STORAGE_PREFIX = 'boardly_following_ids_v1_';
const DEFAULT_CANONICAL_FOLLOW_LIMIT = 500;
export const DEFAULT_FOLLOW_TIMEOUT_MS = 10_000;

export interface FollowMutationResult {
  following: boolean;
  followersCount: number;
  followingCount: number;
  changed: boolean;
}

function toNonNegInt(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.floor(num);
}

function withFollowSignalTimeout<T>(
  promise: Promise<T>,
  timeoutMs = DEFAULT_FOLLOW_TIMEOUT_MS,
  signal?: AbortSignal,
  label = 'Follow request'
): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(new Error(`${label} aborted`));
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      if (signal && onAbort) {
        signal.removeEventListener('abort', onAbort);
      }
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);

    const onAbort = signal
      ? () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error(`${label} aborted`));
        }
      : null;

    if (signal && onAbort) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    promise.then(
      (val) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(val);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      }
    );
  });
}

/**
 * Pure helper: extracts unique, non-self user IDs from canonical `follows` edge records.
 * Used by both count computation and follower/following list views so counts and lists
 * are guaranteed to come from the exact same source of truth.
 */
export function extractCanonicalFollowIds(
  docs: Array<{ id?: string; data: () => Record<string, any> | undefined }>,
  ownerUid: string,
  direction: 'followers' | 'following'
): string[] {
  const ids = new Set<string>();
  const primaryField = direction === 'followers' ? 'followerId' : 'followingId';
  const fallbackField = direction === 'followers' ? 'followerUid' : 'followingUid';

  for (const d of docs) {
    const data = d.data?.() ?? {};
    const raw = String(data[primaryField] ?? data[fallbackField] ?? '').trim();
    if (raw && raw !== ownerUid) {
      ids.add(raw);
    }
  }
  return Array.from(ids);
}

/**
 * Pure helper: computes the next atomic follow transition counts (idempotent & non-negative).
 */
export function computeAtomicFollowTransition(params: {
  currentlyFollowing: boolean;
  nextFollowing: boolean;
  currentTargetFollowers: unknown;
  currentActorFollowing: unknown;
}): {
  changed: boolean;
  nextTargetFollowersCount: number;
  nextActorFollowingCount: number;
} {
  const curTarget = toNonNegInt(params.currentTargetFollowers);
  const curActor = toNonNegInt(params.currentActorFollowing);

  if (params.currentlyFollowing === params.nextFollowing) {
    return {
      changed: false,
      nextTargetFollowersCount: curTarget,
      nextActorFollowingCount: curActor,
    };
  }

  const delta = params.nextFollowing ? 1 : -1;
  return {
    changed: true,
    nextTargetFollowersCount: Math.max(0, curTarget + delta),
    nextActorFollowingCount: Math.max(0, curActor + delta),
  };
}

export function getCachedFollowingIds(userId?: string | null): string[] | null {
  if (!userId || userId.startsWith('guest_')) return [];
  const mem = followingIdsMemoryCache.get(userId);
  if (mem) {
    return [...mem.ids];
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${FOLLOWING_IDS_STORAGE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed: { ids?: unknown; ts?: unknown; coverage?: unknown } | null = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.ids)) {
      const clean = Array.from(
        new Set(
          parsed.ids
            .map((id: unknown) => String(id || '').trim())
            .filter((id: string) => Boolean(id) && id !== userId)
        )
      );
      followingIdsMemoryCache.set(userId, {
        ids: clean,
        ts: typeof parsed.ts === 'number' ? parsed.ts : 0,
        coverage: typeof parsed.coverage === 'number' ? parsed.coverage : 0,
      });
      return [...clean];
    }
  } catch {
    // Ignore storage read failure
  }
  return null;
}

export function setCachedFollowingIds(userId: string, ids: Iterable<string>, coverage = 0): string[] {
  if (!userId || userId.startsWith('guest_')) return [];
  const clean = Array.from(
    new Set(
      Array.from(ids)
        .map((id) => String(id || '').trim())
        .filter((id) => Boolean(id) && id !== userId)
    )
  );
  const ts = Date.now();
  followingIdsMemoryCache.set(userId, { ids: clean, ts, coverage });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        `${FOLLOWING_IDS_STORAGE_PREFIX}${userId}`,
        JSON.stringify({ ids: clean, ts, coverage })
      );
    } catch {
      // Ignore storage quota failure
    }
  }
  return clean;
}

export function getCachedCanonicalFollowList(
  userId?: string | null,
  direction: 'followers' | 'following' = 'followers',
  maxCount = DEFAULT_CANONICAL_FOLLOW_LIMIT
): CanonicalFollowListResult | null {
  if (!userId) return null;
  const key = `${userId}:${direction}:${maxCount}`;
  const entry = canonicalFollowListCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CANONICAL_FOLLOW_CACHE_TTL_MS) {
    return null;
  }
  return entry.result;
}

// Only cache confirmed totals for the current account and tab. Never persist
// names, profile data or lists here. Revalidate via getCanonicalFollowList.
const totalKey = (direction: string) => 'boardly:own-count:v1:' + direction;
function clearStoredTotals(uid?: string) {
  for (const direction of ['followers', 'following']) {
    try {
      const key = totalKey(direction);
      const raw = sessionStorage.getItem(key);
      if (raw && (!uid || JSON.parse(raw)?.uid === uid)) sessionStorage.removeItem(key);
    } catch { /* unavailable storage */ }
  }
}

export function getCachedFollowCount(
  userId?: string | null,
  direction: 'followers' | 'following' = 'followers'
): number | null {
  if (!userId) return null;
  const entry = canonicalFollowListCache.get(`${userId}:${direction}:${DEFAULT_CANONICAL_FOLLOW_LIMIT}`);
  // A recent confirmed count can render while the canonical list revalidates.
  if (entry && Date.now() - entry.ts < 5 * 60_000) return entry.result.total;
  if (auth.currentUser?.uid !== userId) return null;
  try {
    const cached = JSON.parse(sessionStorage.getItem(totalKey(direction)) || 'null');
    const age = Date.now() - cached?.ts;
    if (cached?.uid === userId && age >= 0 && age < 300_000 &&
        Number.isInteger(cached.total) && cached.total >= 0 && cached.total <= DEFAULT_CANONICAL_FOLLOW_LIMIT) {
      return cached.total;
    }
  } catch { /* no usable snapshot */ }
  return null;
}

export function invalidateFollowCache(uid?: string): void {
  clearStoredTotals(uid);
  if (!uid) {
    followingCacheEpoch = Symbol();
    followingCacheGeneration.clear();
    isFollowingMemoryCache.clear();
    followingIdsMemoryCache.clear();
    canonicalFollowListCache.clear();
    canonicalFollowInFlight.clear();
    return;
  }
  followingCacheGeneration.set(uid, Symbol());
  followingIdsMemoryCache.delete(uid);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(`${FOLLOWING_IDS_STORAGE_PREFIX}${uid}`);
    } catch {
      // Storage may not be available.
    }
  }
  for (const key of canonicalFollowListCache.keys()) {
    if (key.startsWith(`${uid}:`)) {
      canonicalFollowListCache.delete(key);
    }
  }
  for (const key of canonicalFollowInFlight.keys()) {
    if (key.startsWith(`${uid}:`)) {
      canonicalFollowInFlight.delete(key);
    }
  }
  for (const key of isFollowingMemoryCache.keys()) {
    if (key.startsWith(`${uid}_`) || key.endsWith(`_${uid}`)) {
      isFollowingMemoryCache.delete(key);
    }
  }
}

/**
 * Checks if `currentUserId` is currently following `targetUserId`.
 * Reads strictly from the canonical `follows/{currentUserId}_{targetUserId}` document.
 */
export async function checkIsFollowing(
  currentUserId: string,
  targetUserId: string,
  options?: { forceRefresh?: boolean }
): Promise<boolean> {
  if (!currentUserId || !targetUserId || currentUserId === targetUserId) {
    return false;
  }

  const cacheKey = `${currentUserId}_${targetUserId}`;
  if (!options?.forceRefresh) {
    const cached = isFollowingMemoryCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < FOLLOW_CACHE_TTL_MS) {
      return cached.following;
    }
  }

  const followSnap = await getDoc(doc(db, 'follows', cacheKey));
  const following = followSnap.exists();
  isFollowingMemoryCache.set(cacheKey, { following, ts: Date.now() });
  return following;
}

export const isFollowing = checkIsFollowing;

function isFirestoreNotFoundError(err: unknown): boolean {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return code === 'not-found' || /no document to update/i.test(msg);
}

/**
 * Atomically sets the follow relationship (`nextFollowing = true | false`) in Firestore
 * using `runTransaction` so the canonical edge doc (`follows/{followerId}_{followingId}`),
 * subcollection mirrors, and `followersCount`/`followingCount` counters all succeed or
 * roll back together with zero partial writes.
 */
async function performFollowStateChange(
  currentUserId: string,
  targetUserId: string,
  nextFollowing: boolean,
  followerMeta?: {
    followerName?: string;
    followerAvatar?: string | null;
    followerFrame?: string | null;
  }
): Promise<FollowMutationResult> {
  if (!currentUserId || !targetUserId) {
    throw new Error('Both user IDs are required.');
  }
  if (currentUserId === targetUserId) {
    throw new Error('You cannot follow yourself.');
  }
  if (auth.currentUser && auth.currentUser.uid !== currentUserId) {
    throw new Error('Authentication mismatch. Please refresh and try again.');
  }

  let resolvedFollowerName = followerMeta?.followerName?.trim() || '';
  let resolvedFollowerAvatar: string | null = resolveCosmeticItemId(
    followerMeta?.followerAvatar,
    'avatar'
  );
  let resolvedFollowerFrame: string | null = resolveCosmeticItemId(
    followerMeta?.followerFrame,
    'frame'
  );

  if (!resolvedFollowerName && auth.currentUser?.uid === currentUserId) {
    resolvedFollowerName = auth.currentUser.displayName?.trim() || '';
  }

  const currentUserDoc = doc(db, 'users', currentUserId);
  const targetUserDoc = doc(db, 'users', targetUserId);
  const currentPublicDoc = doc(db, 'publicProfiles', currentUserId);
  const targetPublicDoc = doc(db, 'publicProfiles', targetUserId);

  const followDocRef = doc(db, 'follows', `${currentUserId}_${targetUserId}`);
  const userFollowingRef = doc(db, 'users', currentUserId, 'following', targetUserId);
  const userFollowerRef = doc(db, 'users', targetUserId, 'followers', currentUserId);
  const pubFollowingRef = doc(db, 'publicProfiles', currentUserId, 'following', targetUserId);
  const pubFollowerRef = doc(db, 'publicProfiles', targetUserId, 'followers', currentUserId);

  const executeAtomicTransaction = async (includeTargetUserDoc: boolean) =>
    runTransaction(db, async (tx) => {
      // 1. All reads MUST happen before any writes inside a Firestore transaction.
      // Note: `users/{targetUserId}` is NOT read because Firestore rules restrict reading
      // another user's private `users/{uid}` doc to the owner or an admin. Reading
      // `publicProfiles/{targetUserId}` + canonical `follows/{cur}_{tgt}` works identically
      // for both normal non-admin accounts and admin accounts.
      const [followSnap, curPubSnap, tgtPubSnap, curUserSnap] = await Promise.all([
        tx.get(followDocRef),
        tx.get(currentPublicDoc),
        tx.get(targetPublicDoc),
        tx.get(currentUserDoc),
      ]);

      const curUserData = curUserSnap.exists() ? curUserSnap.data() : null;
      const curPubData = curPubSnap.exists() ? curPubSnap.data() : null;
      const tgtPubData = tgtPubSnap.exists() ? tgtPubSnap.data() : null;

      let actorName = resolvedFollowerName;
      let actorAvatar = resolvedFollowerAvatar;
      let actorFrame = resolvedFollowerFrame;

      if (!actorName && curUserData) {
        actorName = String(curUserData.displayName || curUserData.username || '').trim();
        actorAvatar =
          actorAvatar ||
          resolveCosmeticItemId(
            curUserData.equipped?.avatar || curUserData.equippedAvatar || curUserData.avatar,
            'avatar'
          );
        actorFrame =
          actorFrame ||
          resolveCosmeticItemId(curUserData.equipped?.frame || curUserData.frame, 'frame');
      }
      if (!actorName && curPubData) {
        actorName = String(curPubData.displayName || curPubData.username || '').trim();
        actorAvatar =
          actorAvatar ||
          resolveCosmeticItemId(
            curPubData.equippedAvatar || curPubData.equipped?.avatar || curPubData.avatar,
            'avatar'
          );
        actorFrame =
          actorFrame ||
          resolveCosmeticItemId(curPubData.equippedFrame || curPubData.frame, 'frame');
      }
      if (!actorName) {
        actorName = 'A student';
      }

      const transition = computeAtomicFollowTransition({
        currentlyFollowing: followSnap.exists(),
        nextFollowing,
        currentTargetFollowers: tgtPubData?.followersCount ?? 0,
        currentActorFollowing: curPubData?.followingCount ?? curUserData?.followingCount ?? 0,
      });

      if (!transition.changed) {
        return {
          changed: false,
          following: nextFollowing,
          followersCount: transition.nextTargetFollowersCount,
          followingCount: transition.nextActorFollowingCount,
          actorName,
          actorAvatar,
          actorFrame,
        };
      }

      // 2. Atomic writes: canonical edge + subcollection mirrors + denormalized counters
      if (nextFollowing) {
        const payloadTarget = {
          uid: targetUserId,
          targetId: targetUserId,
          targetUserId,
          createdAt: serverTimestamp(),
        };
        const payloadFollower = {
          uid: currentUserId,
          followerId: currentUserId,
          followerName: actorName,
          followerAvatar: actorAvatar,
          followerFrame: actorFrame,
          createdAt: serverTimestamp(),
        };

        tx.set(followDocRef, {
          followerId: currentUserId,
          followingId: targetUserId,
          followerName: actorName,
          followerAvatar: actorAvatar,
          followerFrame: actorFrame,
          createdAt: serverTimestamp(),
        });
        tx.set(userFollowingRef, payloadTarget);
        tx.set(userFollowerRef, payloadFollower);
        tx.set(pubFollowingRef, payloadTarget);
        tx.set(pubFollowerRef, payloadFollower);
      } else {
        tx.delete(followDocRef);
        tx.delete(userFollowingRef);
        tx.delete(userFollowerRef);
        tx.delete(pubFollowingRef);
        tx.delete(pubFollowerRef);
      }

      if (curUserSnap.exists()) {
        tx.update(currentUserDoc, {
          followingCount: transition.nextActorFollowingCount,
          updatedAt: serverTimestamp(),
        });
      }
      if (curPubSnap.exists()) {
        tx.update(currentPublicDoc, {
          followingCount: transition.nextActorFollowingCount,
          updatedAt: serverTimestamp(),
        });
      }
      if (tgtPubSnap.exists()) {
        tx.update(targetPublicDoc, {
          followersCount: transition.nextTargetFollowersCount,
          updatedAt: serverTimestamp(),
        });
      }
      if (includeTargetUserDoc) {
        tx.update(targetUserDoc, {
          followersCount: transition.nextTargetFollowersCount,
          updatedAt: serverTimestamp(),
        });
      }

      return {
        changed: true,
        following: nextFollowing,
        followersCount: transition.nextTargetFollowersCount,
        followingCount: transition.nextActorFollowingCount,
        actorName,
        actorAvatar,
        actorFrame,
      };
    });

  let txResult;
  try {
    txResult = await executeAtomicTransaction(true);
  } catch (err) {
    // Only retry atomically without `users/{targetUserId}` if that doc genuinely does not exist
    // (e.g., an orphan publicProfile). Never swallow permission-denied or fall back to non-atomic writes.
    if (isFirestoreNotFoundError(err)) {
      txResult = await executeAtomicTransaction(false);
    } else {
      throw err;
    }
  }

  // Re-read authoritative counts from the canonical `follows` sources so UI counts
  // immediately match the exact list length even if a pre-existing stored counter was drifted.
  const previousFollowingIds = getCachedFollowingIds(currentUserId);
  invalidateFollowCache(targetUserId);
  invalidateFollowCache(currentUserId);
  invalidatePublicProfileCache(targetUserId);
  invalidatePublicProfileCache(currentUserId);

  // Sync D1 mirror promptly (bounded at 2.5s) before re-reading canonical follow lists so unfollow/follow parity holds immediately
  if (txResult.changed) {
    const mirrorPromise = (async () => {
      try {
        const token = await Promise.race([
          auth.currentUser?.getIdToken(false).catch(() => null) ?? Promise.resolve(null),
          new Promise<null>((r) => setTimeout(() => r(null), 1000)),
        ]);
        await fetch('/api/follows', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            followerUid: currentUserId,
            followingUid: targetUserId,
            action: nextFollowing ? 'follow' : 'unfollow',
            followerName: txResult.actorName,
            followerAvatar: txResult.actorAvatar,
            followerFrame: txResult.actorFrame,
          }),
        }).catch(() => {});
      } catch {
        // Best-effort mirror only; canonical Firestore transaction already committed
      }
    })();

    await Promise.race([mirrorPromise, new Promise<void>((r) => setTimeout(r, 2500))]);

    if (nextFollowing) {
      void notifyUserOfNewFollower({
        targetUserId,
        followerId: currentUserId,
        followerName: txResult.actorName,
        followerAvatar: txResult.actorAvatar,
        followerFrame: txResult.actorFrame,
      });
    }
  }

  let authoritativeTargetFollowers = txResult.followersCount;
  let authoritativeActorFollowing = txResult.followingCount;

  try {
    const [targetFollowersList, actorFollowingList] = await Promise.all([
      getCanonicalFollowList(targetUserId, 'followers', DEFAULT_CANONICAL_FOLLOW_LIMIT, {
        forceRefresh: true,
      }),
      getCanonicalFollowList(currentUserId, 'following', DEFAULT_CANONICAL_FOLLOW_LIMIT, {
        forceRefresh: true,
      }),
    ]);
    authoritativeTargetFollowers = targetFollowersList.total;
    authoritativeActorFollowing = actorFollowingList.total;
    setCachedFollowingIds(currentUserId, actorFollowingList.ids, DEFAULT_CANONICAL_FOLLOW_LIMIT);

    updateNotificationStoreFollowingIds(
      currentUserId,
      new Set(actorFollowingList.ids),
      !nextFollowing ? targetUserId : undefined
    );
  } catch {
    // Keep atomic transaction counts if the post-commit count read is transiently unavailable
    const cachedActorFollowing = new Set(getCachedFollowingIds(currentUserId) ?? previousFollowingIds ?? []);
    if (nextFollowing) {
      cachedActorFollowing.add(targetUserId);
    } else {
      cachedActorFollowing.delete(targetUserId);
    }
    setCachedFollowingIds(currentUserId, cachedActorFollowing);
    updateNotificationStoreFollowingIds(
      currentUserId,
      cachedActorFollowing,
      !nextFollowing ? targetUserId : undefined
    );
  }

  isFollowingMemoryCache.set(`${currentUserId}_${targetUserId}`, {
    following: nextFollowing,
    ts: Date.now(),
  });

  return {
    following: nextFollowing,
    followersCount: authoritativeTargetFollowers,
    followingCount: authoritativeActorFollowing,
    changed: txResult.changed,
  };
}

export async function followUser(
  currentUserId: string,
  targetUserId: string,
  followerMeta?: {
    followerName?: string;
    followerAvatar?: string | null;
    followerFrame?: string | null;
  }
): Promise<FollowMutationResult> {
  return performFollowStateChange(currentUserId, targetUserId, true, followerMeta);
}

export async function unfollowUser(
  currentUserId: string,
  targetUserId: string
): Promise<FollowMutationResult> {
  return performFollowStateChange(currentUserId, targetUserId, false);
}

export async function toggleFollowUser(
  currentUserId: string,
  targetUserId: string,
  followerMeta?: {
    followerName?: string;
    followerAvatar?: string | null;
    followerFrame?: string | null;
  }
): Promise<FollowMutationResult> {
  const currentlyFollowing = await checkIsFollowing(currentUserId, targetUserId, {
    forceRefresh: true,
  });
  return performFollowStateChange(
    currentUserId,
    targetUserId,
    !currentlyFollowing,
    followerMeta
  );
}

async function fetchFollowListFromD1Api(
  userId: string,
  direction: 'followers' | 'following',
  maxCount: number,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<{
  ids: string[];
  users: FollowUserSummary[];
  aliasMap: Record<string, string>;
  excludedAliasIds: string[];
}> {
  if (typeof fetch !== 'function') {
    throw new Error('fetch unavailable');
  }
  const timeoutMs = Math.max(1000, options?.timeoutMs ?? DEFAULT_FOLLOW_TIMEOUT_MS);
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort(options?.signal?.reason);
  if (options?.signal) {
    if (options.signal.aborted) {
      controller.abort(options.signal.reason);
    } else {
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => {
    controller.abort(new Error(`Follow API timed out after ${Math.round(timeoutMs / 1000)}s`));
  }, timeoutMs);

  try {
    let token: string | null = null;
    if (auth.currentUser) {
      token = await Promise.race([
        auth.currentUser.getIdToken(false).catch(() => null),
        new Promise<null>((r) => setTimeout(() => r(null), 1500)),
      ]);
    }

    const endpoint = direction === 'followers' ? '/api/followers' : '/api/following';
    const pageLimit = Math.min(50, Math.max(1, maxCount));
    const collectedUsers: FollowUserSummary[] = [];
    const collectedIds: string[] = [];
    const seenIds = new Set<string>();
    const mergedAliasMap: Record<string, string> = {};
    const mergedExcludedAliases = new Set<string>([userId]);

    let offset = 0;
    let hasMore = true;
    const maxPages = Math.ceil(Math.max(1, maxCount) / pageLimit);

    for (let page = 0; page < maxPages && hasMore; page++) {
      const url = `${endpoint}?uid=${encodeURIComponent(userId)}&limit=${pageLimit}&offset=${offset}&_t=${Date.now()}`;
      const res = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        signal: controller.signal,
        headers: {
          'Cache-Control': 'no-cache',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!res.ok) {
        throw new Error(`Follow API failed with status ${res.status}`);
      }
      const json: any = await res.json().catch(() => null);
      if (!json || json.success === false) {
        throw new Error(json?.error || 'Invalid follow API response');
      }

      if (json.aliasMap && typeof json.aliasMap === 'object') {
        for (const [raw, canon] of Object.entries(json.aliasMap)) {
          if (raw && typeof canon === 'string' && canon.trim()) {
            mergedAliasMap[raw] = canon.trim();
          }
        }
      }
      if (Array.isArray(json.excludedAliasIds)) {
        for (const aliasId of json.excludedAliasIds) {
          const clean = String(aliasId || '').trim();
          if (clean) mergedExcludedAliases.add(clean);
        }
      }

      const rawList = Array.isArray(direction === 'followers' ? json.followers : json.following)
        ? (direction === 'followers' ? json.followers : json.following)
        : [];
      const rawIds = Array.isArray(direction === 'followers' ? json.followerIds : json.followingIds)
        ? (direction === 'followers' ? json.followerIds : json.followingIds)
        : [];

      for (const item of rawList) {
        const uId = String(item?.uid || '').trim();
        if (!uId || mergedExcludedAliases.has(uId) || seenIds.has(uId)) continue;
        seenIds.add(uId);
        collectedIds.push(uId);
        const safeAvatarUrl =
          sanitizeCustomMediaUrl(item.customAvatarUrl) ||
          sanitizeCustomMediaUrl(item.avatarUrl) ||
          sanitizeCustomMediaUrl(item.avatar_url) ||
          sanitizeCustomMediaUrl(item.photoURL) ||
          sanitizeCustomMediaUrl(item.avatar) ||
          null;
        collectedUsers.push({
          uid: uId,
          displayName: String(item.displayName || item.username || 'Student'),
          username: item.username ?? null,
          avatar: item.avatar ?? safeAvatarUrl ?? null,
          avatarUrl: safeAvatarUrl,
          avatar_url: safeAvatarUrl,
          customAvatarUrl: safeAvatarUrl,
          photoURL: safeAvatarUrl,
          equippedAvatar: item.equippedAvatar ?? item.avatar ?? null,
          frame: item.frame ?? null,
          equippedFrame: item.equippedFrame ?? item.frame ?? null,
          level: typeof item.level === 'number' ? item.level : 1,
          role: item.role ?? 'student',
          customRole: item.customRole ?? null,
          plan: item.plan ?? item.planTier ?? null,
          planTier: item.planTier ?? item.plan ?? null,
          isPro: typeof item.isPro === 'boolean' ? item.isPro : undefined,
          isPlus: typeof item.isPlus === 'boolean' ? item.isPlus : undefined,
          isMax: typeof item.isMax === 'boolean' ? item.isMax : undefined,
          isPremium: typeof item.isPremium === 'boolean' ? item.isPremium : undefined,
          isAdmin: typeof item.isAdmin === 'boolean' ? item.isAdmin : undefined,
          isSuperAdmin: typeof item.isSuperAdmin === 'boolean' ? item.isSuperAdmin : undefined,
          plusBadge: item.plusBadge ?? null,
          plus_badge_id: item.plus_badge_id ?? item.plusBadge ?? null,
          plus_badge_design: item.plus_badge_design ?? item.plusBadge ?? null,
          plus_badge_visible: item.plus_badge_visible ?? true,
          proBadge: item.proBadge ?? null,
          proBadgeDesign: item.proBadgeDesign ?? null,
          proBadgeVisible: item.proBadgeVisible ?? true,
          followedAt: typeof item.followedAt === 'number' ? item.followedAt : undefined,
        });
      }

      for (const rawId of rawIds) {
        const uId = String(rawId || '').trim();
        if (!uId || mergedExcludedAliases.has(uId) || seenIds.has(uId)) continue;
        seenIds.add(uId);
        collectedIds.push(uId);
      }

      const pageAdvanced = rawList.length > 0 ? rawList.length : rawIds.length;
      hasMore = Boolean(json.hasMore) && pageAdvanced > 0 && collectedIds.length < maxCount;
      offset += pageAdvanced > 0 ? pageAdvanced : pageLimit;
    }

    return {
      ids: collectedIds.slice(0, maxCount),
      users: collectedUsers.slice(0, maxCount),
      aliasMap: mergedAliasMap,
      excludedAliasIds: Array.from(mergedExcludedAliases),
    };
  } finally {
    clearTimeout(timer);
    if (options?.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Single source of truth for a user's following list: top-level Firestore `follows` collection.
 */
export async function getFollowingIds(
  userId: string,
  maxCount = DEFAULT_CANONICAL_FOLLOW_LIMIT,
  options?: { forceRefresh?: boolean; signal?: AbortSignal; timeoutMs?: number }
): Promise<string[]> {
  if (!userId || userId.startsWith('guest_')) return [];

  if (!options?.forceRefresh) {
    const mem = followingIdsMemoryCache.get(userId);
    if (mem && mem.coverage >= maxCount && Date.now() - mem.ts < 30_000) {
      return mem.ids.slice(0, maxCount);
    }
  }

  const current = captureFollowingCache(userId);
  const snapshotAtStart = followingIdsMemoryCache.get(userId);
  const ids = await queryFollowingIds(userId, maxCount, options);
  // A narrow feed query cannot replace the larger app-wide snapshot.
  if (maxCount >= DEFAULT_CANONICAL_FOLLOW_LIMIT && current() &&
      followingIdsMemoryCache.get(userId) === snapshotAtStart) {
    setCachedFollowingIds(userId, ids, maxCount);
  }
  return ids;
}

async function queryFollowingIds(
  userId: string,
  maxCount: number,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<string[]> {
  if (!userId || userId.startsWith('guest_')) return [];
  const followsSnap = await withFollowSignalTimeout(
    getDocs(query(collection(db, 'follows'), where('followerId', '==', userId), limit(maxCount))),
    options?.timeoutMs ?? DEFAULT_FOLLOW_TIMEOUT_MS,
    options?.signal,
    'Following'
  );
  return extractCanonicalFollowIds(followsSnap.docs, userId, 'following').slice(0, maxCount);
}

/**
 * Single source of truth for a user's followers list: top-level Firestore `follows` collection.
 */
export async function getFollowerIds(
  userId: string,
  maxCount = DEFAULT_CANONICAL_FOLLOW_LIMIT,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<string[]> {
  if (!userId) return [];

  const followsSnap = await withFollowSignalTimeout(
    getDocs(query(collection(db, 'follows'), where('followingId', '==', userId), limit(maxCount))),
    options?.timeoutMs ?? DEFAULT_FOLLOW_TIMEOUT_MS,
    options?.signal,
    'Followers'
  );
  return extractCanonicalFollowIds(followsSnap.docs, userId, 'followers').slice(0, maxCount);
}

/**
 * Fetches both D1 (`/api/followers` or `/api/following`, with email-based Supabase-UUID -> Firebase-UID alias mapping)
 * and Firestore `follows` in parallel with a 10s timeout + AbortSignal, returning deduplicated IDs,
 * exact total count from that same result, and pre-hydrated user summaries.
 */
export async function getCanonicalFollowList(
  userId: string,
  direction: 'followers' | 'following',
  maxCount = DEFAULT_CANONICAL_FOLLOW_LIMIT,
  options?: { forceRefresh?: boolean; signal?: AbortSignal; timeoutMs?: number }
): Promise<CanonicalFollowListResult> {
  if (!userId) return { ids: [], total: 0, users: [] };
  const timeoutMs = options?.timeoutMs ?? DEFAULT_FOLLOW_TIMEOUT_MS;
  const cacheKey = `${userId}:${direction}:${maxCount}`;

  if (!options?.forceRefresh) {
    const cached = getCachedCanonicalFollowList(userId, direction, maxCount);
    if (cached) {
      return cached;
    }
    const existingInFlight = canonicalFollowInFlight.get(cacheKey);
    if (existingInFlight) {
      return withFollowSignalTimeout(
        existingInFlight,
        timeoutMs,
        options?.signal,
        direction === 'followers' ? 'Followers' : 'Following'
      );
    }
  }

  const current = captureFollowingCache(userId);
  const snapshotAtStart = followingIdsMemoryCache.get(userId);
  const runCanonicalFetch = async (): Promise<CanonicalFollowListResult> => {
    // Do NOT bind an individual caller's AbortSignal into a shared in-flight request unless forceRefresh
    const sharedSignal = options?.forceRefresh ? options?.signal : undefined;
    const apiPromise =
      typeof window !== 'undefined' || typeof fetch === 'function'
        ? fetchFollowListFromD1Api(userId, direction, maxCount, {
            signal: sharedSignal,
            timeoutMs,
          })
        : Promise.reject(new Error('No fetch'));

    const firestorePromise =
      direction === 'followers'
        ? getFollowerIds(userId, maxCount, { signal: sharedSignal, timeoutMs })
        : queryFollowingIds(userId, maxCount, {
            signal: sharedSignal,
            timeoutMs,
          });

    let apiResult: PromiseSettledResult<{
      ids: string[];
      users: FollowUserSummary[];
      aliasMap: Record<string, string>;
      excludedAliasIds: string[];
    }> = {
      status: 'rejected',
      reason: new Error('Not started'),
    };
    let fsResult: PromiseSettledResult<string[]> = {
      status: 'rejected',
      reason: new Error('Not started'),
    };

    const fsSettledPromise = firestorePromise.then(
      (value): PromiseSettledResult<string[]> => ({ status: 'fulfilled', value }),
      (reason): PromiseSettledResult<string[]> => ({ status: 'rejected', reason })
    );

    try {
      const apiData = await apiPromise;
      apiResult = { status: 'fulfilled', value: apiData };
      // D1 succeeded; wait briefly (up to 1500ms) for Firestore to join any unmirrored edges, without hanging 10s
      fsResult = await Promise.race([
        fsSettledPromise,
        new Promise<PromiseSettledResult<string[]>>((resolve) =>
          setTimeout(() => resolve({ status: 'rejected', reason: new Error('Firestore grace elapsed') }), 1500)
        ),
      ]);
    } catch (apiErr) {
      apiResult = { status: 'rejected', reason: apiErr };
      if (sharedSignal?.aborted) {
        throw apiErr instanceof Error ? apiErr : new Error('Aborted');
      }
      fsResult = await fsSettledPromise;
    }

    if (apiResult.status === 'rejected' && fsResult.status === 'rejected') {
      const err = apiResult.reason || fsResult.reason;
      throw err instanceof Error ? err : new Error('Could not load follow list.');
    }

    const userById = new Map<string, FollowUserSummary>();
    const orderedIds: string[] = [];
    const seen = new Set<string>();
    const aliasMap = apiResult.status === 'fulfilled' ? apiResult.value.aliasMap : {};
    const excludedAliases = new Set<string>([
      userId,
      ...(apiResult.status === 'fulfilled' ? apiResult.value.excludedAliasIds : []),
    ]);

    if (apiResult.status === 'fulfilled') {
      for (const u of apiResult.value.users) {
        if (!u.uid || excludedAliases.has(u.uid) || seen.has(u.uid)) continue;
        seen.add(u.uid);
        orderedIds.push(u.uid);
        userById.set(u.uid, u);
      }
      for (const id of apiResult.value.ids) {
        if (!id || excludedAliases.has(id) || seen.has(id)) continue;
        seen.add(id);
        orderedIds.push(id);
      }
    }

    if (fsResult.status === 'fulfilled') {
      for (const rawId of fsResult.value) {
        if (!rawId || excludedAliases.has(rawId)) continue;
        const canonicalId = aliasMap[rawId] || rawId;
        if (!canonicalId || excludedAliases.has(canonicalId) || seen.has(canonicalId)) continue;
        seen.add(canonicalId);
        orderedIds.push(canonicalId);
      }
    }

    const finalIds = orderedIds.slice(0, maxCount);
    const finalUsers = finalIds
      .map((id) => userById.get(id))
      .filter((u): u is FollowUserSummary => Boolean(u));

    const result: CanonicalFollowListResult = {
      ids: finalIds,
      total: finalIds.length,
      users: finalUsers,
    };
    if (current() && canonicalFollowInFlight.get(cacheKey) === promise) {
      canonicalFollowListCache.set(cacheKey, { result, ts: Date.now() });
      if (maxCount === DEFAULT_CANONICAL_FOLLOW_LIMIT && auth.currentUser?.uid === userId) {
        try {
          sessionStorage.setItem(totalKey(direction), JSON.stringify({ uid: userId, total: result.total, ts: Date.now() }));
        } catch { /* memory cache still works */ }
      }
      if (direction === 'following' && maxCount >= DEFAULT_CANONICAL_FOLLOW_LIMIT &&
          followingIdsMemoryCache.get(userId) === snapshotAtStart) {
        setCachedFollowingIds(userId, finalIds, maxCount);
      }
    }
    return result;
  };

  const promise = runCanonicalFetch().finally(() => {
    if (canonicalFollowInFlight.get(cacheKey) === promise) {
      canonicalFollowInFlight.delete(cacheKey);
    }
  });
  canonicalFollowInFlight.set(cacheKey, promise);

  return withFollowSignalTimeout(
    promise,
    timeoutMs,
    options?.signal,
    direction === 'followers' ? 'Followers' : 'Following'
  );
}

export async function getFollowers(
  userId: string,
  maxCount = DEFAULT_CANONICAL_FOLLOW_LIMIT
): Promise<Array<{ uid: string; followerId: string }>> {
  const { ids } = await getCanonicalFollowList(userId, 'followers', maxCount);
  return ids.map((id) => ({ uid: id, followerId: id }));
}

export async function getFollowing(
  userId: string,
  maxCount = DEFAULT_CANONICAL_FOLLOW_LIMIT
): Promise<Array<{ uid: string; targetId: string }>> {
  const { ids } = await getCanonicalFollowList(userId, 'following', maxCount);
  return ids.map((id) => ({ uid: id, targetId: id }));
}

/**
 * Resolves a list of UIDs into rich `FollowUserSummary` objects for Followers / Following modals.
 */
export async function getUsersByIds(
  uids: string[],
  maxCount = 50,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<FollowUserSummary[]> {
  if (!uids || uids.length === 0) return [];
  const cleanUids = Array.from(new Set(uids.filter(Boolean))).slice(0, maxCount);
  const profilesMap: Map<string, PublicProfile> = await withFollowSignalTimeout(
    getPublicProfiles(cleanUids),
    options?.timeoutMs ?? DEFAULT_FOLLOW_TIMEOUT_MS,
    options?.signal,
    'Follow profiles'
  );

  return cleanUids.map((uid) => {
    const p = profilesMap.get(uid) as (PublicProfile & Record<string, any>) | undefined;
    const safeAvatarUrl =
      sanitizeCustomMediaUrl(p?.customAvatarUrl) ||
      sanitizeCustomMediaUrl(p?.avatarUrl) ||
      sanitizeCustomMediaUrl(p?.avatar_url) ||
      sanitizeCustomMediaUrl(p?.photoURL) ||
      sanitizeCustomMediaUrl(p?.avatar) ||
      null;
    const cosmeticOrMatrixAvatar =
      p?.equippedAvatar || resolveCosmeticItemId(p?.avatar, 'avatar') || null;
    return {
      uid,
      displayName: p?.displayName || 'Student',
      username: p?.username,
      avatar: cosmeticOrMatrixAvatar || safeAvatarUrl || null,
      avatarKey: p?.avatarKey,
      avatarVariant: p?.avatarVariant,
      avatarUrl: safeAvatarUrl,
      avatar_url: safeAvatarUrl,
      customAvatarUrl: safeAvatarUrl,
      photoURL: safeAvatarUrl,
      equippedAvatar: cosmeticOrMatrixAvatar || (safeAvatarUrl ? 'custom' : null),
      frame: p?.equippedFrame || p?.frame || null,
      equippedFrame: p?.equippedFrame || p?.frame || null,
      nameplate: p?.equippedNameplate || p?.nameplate || null,
      banner: p?.equippedBanner || p?.banner || null,
      role: p?.role || 'student',
      customRole: p?.customRole,
      plan: p?.plan ?? p?.planTier ?? null,
      planTier: p?.planTier ?? p?.plan ?? null,
      isPro: typeof p?.isPro === 'boolean' ? p.isPro : undefined,
      isPlus: typeof p?.isPlus === 'boolean' ? p.isPlus : undefined,
      isMax: typeof p?.isMax === 'boolean' ? p.isMax : undefined,
      isPremium: typeof p?.isPremium === 'boolean' ? p.isPremium : undefined,
      isAdmin: typeof p?.isAdmin === 'boolean' ? p.isAdmin : undefined,
      isSuperAdmin: typeof p?.isSuperAdmin === 'boolean' ? p.isSuperAdmin : undefined,
      plusBadge: p?.plusBadge ?? null,
      plus_badge_id: p?.plus_badge_id ?? p?.plusBadge ?? null,
      plus_badge_design: p?.plus_badge_design ?? p?.plusBadge ?? null,
      plus_badge_visible: p?.plus_badge_visible ?? true,
      proBadge: p?.proBadge ?? null,
      targetUniversity: p?.targetUniversity,
      board: p?.board,
      shortId: p?.shortId || uid.slice(0, 6).toUpperCase(),
      badges: p?.badges || [],
    };
  });
}

/**
 * Uses the canonical lists, but publishes each count as soon as its direction resolves.
 */
export async function getFollowCounts(
  userId: string,
  _seedUserData?: Record<string, any> | null,
  _seedPublicData?: Record<string, any> | null,
  options?: {
    forceRefresh?: boolean;
    signal?: AbortSignal;
    timeoutMs?: number;
    onCount?: (direction: 'followers' | 'following', count: number) => void;
  }
): Promise<{ followersCount: number; followingCount: number }> {
  if (!userId) return { followersCount: 0, followingCount: 0 };

  const current = captureFollowingCache(userId);
  return loadProfileFollowCounts(async (direction) => {
    const result = await getCanonicalFollowList(userId, direction, DEFAULT_CANONICAL_FOLLOW_LIMIT, options);
    if (current() && !options?.signal?.aborted && direction === 'following') {
      updateNotificationStoreFollowingIds(userId, new Set(result.ids));
    }
    return result.total;
  }, (direction, count) => {
    if (current() && !options?.signal?.aborted) options?.onCount?.(direction, count);
  });
}

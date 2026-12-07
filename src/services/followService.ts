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

export interface FollowUserSummary {
  uid: string;
  displayName: string;
  username?: string | null;
  avatar?: string | null;
  avatarKey?: string | null;
  avatarVariant?: string | null;
  avatarUrl?: string | null;
  photoURL?: string | null;
  equippedAvatar?: string | null;
  frame?: string | null;
  nameplate?: string | null;
  banner?: string | null;
  role?: string;
  customRole?: string | null;
  targetUniversity?: string | null;
  board?: string | null;
  shortId?: string;
  badges?: string[];
}

// Fast in-memory cache for follow counts & status to make profile reopening instant
const followCountsMemoryCache = new Map<
  string,
  { followersCount: number; followingCount: number; ts: number }
>();
const isFollowingMemoryCache = new Map<string, { following: boolean; ts: number }>();
// Synchronous memory + localStorage cache for user's following list
const followingIdsMemoryCache = new Map<string, { ids: string[]; ts: number }>();
const FOLLOW_CACHE_TTL_MS = 60_000;
const FOLLOWING_IDS_STORAGE_PREFIX = 'boardly_following_ids_v1_';
const DEFAULT_CANONICAL_FOLLOW_LIMIT = 500;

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
    const parsed = JSON.parse(raw);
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
      });
      return [...clean];
    }
  } catch {
    // Ignore storage read failure
  }
  return null;
}

export function setCachedFollowingIds(userId: string, ids: Iterable<string>): string[] {
  if (!userId || userId.startsWith('guest_')) return [];
  const clean = Array.from(
    new Set(
      Array.from(ids)
        .map((id) => String(id || '').trim())
        .filter((id) => Boolean(id) && id !== userId)
    )
  );
  const ts = Date.now();
  followingIdsMemoryCache.set(userId, { ids: clean, ts });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        `${FOLLOWING_IDS_STORAGE_PREFIX}${userId}`,
        JSON.stringify({ ids: clean, ts })
      );
    } catch {
      // Ignore storage quota failure
    }
  }
  return clean;
}

export function invalidateFollowCache(uid?: string): void {
  if (!uid) {
    followCountsMemoryCache.clear();
    isFollowingMemoryCache.clear();
    followingIdsMemoryCache.clear();
    return;
  }
  followCountsMemoryCache.delete(uid);
  followingIdsMemoryCache.delete(uid);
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

  // Re-read authoritative counts from the canonical `follows` collection so UI counts
  // immediately match the exact list length even if a pre-existing stored counter was drifted.
  invalidateFollowCache(targetUserId);
  invalidateFollowCache(currentUserId);
  invalidatePublicProfileCache(targetUserId);
  invalidatePublicProfileCache(currentUserId);

  let authoritativeTargetFollowers = txResult.followersCount;
  let authoritativeActorFollowing = txResult.followingCount;

  try {
    const [targetFollowerIds, actorFollowingIds] = await Promise.all([
      getFollowerIds(targetUserId, DEFAULT_CANONICAL_FOLLOW_LIMIT),
      getFollowingIds(currentUserId, DEFAULT_CANONICAL_FOLLOW_LIMIT, { forceRefresh: true }),
    ]);
    authoritativeTargetFollowers = targetFollowerIds.length;
    authoritativeActorFollowing = actorFollowingIds.length;

    updateNotificationStoreFollowingIds(
      currentUserId,
      new Set(actorFollowingIds),
      !nextFollowing ? targetUserId : undefined
    );
  } catch {
    // Keep atomic transaction counts if the post-commit count read is transiently unavailable
    const cachedActorFollowing = new Set(getCachedFollowingIds(currentUserId) ?? []);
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

  const prevTargetCounts = followCountsMemoryCache.get(targetUserId);
  followCountsMemoryCache.set(targetUserId, {
    followersCount: authoritativeTargetFollowers,
    followingCount: prevTargetCounts?.followingCount ?? 0,
    ts: Date.now(),
  });

  const prevCurrentCounts = followCountsMemoryCache.get(currentUserId);
  followCountsMemoryCache.set(currentUserId, {
    followersCount: prevCurrentCounts?.followersCount ?? 0,
    followingCount: authoritativeActorFollowing,
    ts: Date.now(),
  });

  // Best-effort fire-and-forget D1 mirror for legacy notification pipelines (never authoritative for counts/lists)
  if (txResult.changed) {
    void (async () => {
      try {
        const token = await auth.currentUser?.getIdToken(false).catch(() => null);
        await fetch('/api/follows', {
          method: 'POST',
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

    if (nextFollowing) {
      void notifyUserOfNewFollower({
        targetUserId,
        followerId: currentUserId,
        followerName: txResult.actorName,
        followerAvatar: txResult.actorAvatar,
        followerFrame: txResult.actorFrame,
      });
      // Following back auto-accepts any pending incoming chat request from targetUserId and unlocks chat
      void import('@/services/chatService')
        .then((m) =>
          m.autoAcceptIncomingChatRequestOnFollowBack(currentUserId, targetUserId, {
            displayName: txResult.actorName,
            avatar: txResult.actorAvatar,
            frame: txResult.actorFrame,
          })
        )
        .catch(() => {});
    }
  }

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

/**
 * Single source of truth for a user's following list: top-level Firestore `follows` collection.
 */
export async function getFollowingIds(
  userId: string,
  maxCount = DEFAULT_CANONICAL_FOLLOW_LIMIT,
  options?: { forceRefresh?: boolean }
): Promise<string[]> {
  if (!userId || userId.startsWith('guest_')) return [];

  if (!options?.forceRefresh) {
    const mem = followingIdsMemoryCache.get(userId);
    if (mem && Date.now() - mem.ts < 30_000) {
      return mem.ids.slice(0, maxCount);
    }
  }

  const followsSnap = await getDocs(
    query(collection(db, 'follows'), where('followerId', '==', userId), limit(maxCount))
  );
  const ids = extractCanonicalFollowIds(followsSnap.docs, userId, 'following');
  const finalIds = setCachedFollowingIds(userId, ids);
  return finalIds.slice(0, maxCount);
}

/**
 * Single source of truth for a user's followers list: top-level Firestore `follows` collection.
 */
export async function getFollowerIds(
  userId: string,
  maxCount = DEFAULT_CANONICAL_FOLLOW_LIMIT
): Promise<string[]> {
  if (!userId) return [];

  const followsSnap = await getDocs(
    query(collection(db, 'follows'), where('followingId', '==', userId), limit(maxCount))
  );
  return extractCanonicalFollowIds(followsSnap.docs, userId, 'followers').slice(0, maxCount);
}

/**
 * Returns both the canonical ordered ID list and exact total count from the same Firestore
 * `follows` query, ensuring profile counters and follower/following modals can never diverge.
 */
export async function getCanonicalFollowList(
  userId: string,
  direction: 'followers' | 'following',
  maxCount = DEFAULT_CANONICAL_FOLLOW_LIMIT
): Promise<{ ids: string[]; total: number }> {
  if (!userId) return { ids: [], total: 0 };
  const ids =
    direction === 'followers'
      ? await getFollowerIds(userId, maxCount)
      : await getFollowingIds(userId, maxCount, { forceRefresh: true });
  return { ids, total: ids.length };
}

export async function getFollowers(
  userId: string,
  maxCount = DEFAULT_CANONICAL_FOLLOW_LIMIT
): Promise<Array<{ uid: string; followerId: string }>> {
  const ids = await getFollowerIds(userId, maxCount);
  return ids.map((id) => ({ uid: id, followerId: id }));
}

export async function getFollowing(
  userId: string,
  maxCount = DEFAULT_CANONICAL_FOLLOW_LIMIT
): Promise<Array<{ uid: string; targetId: string }>> {
  const ids = await getFollowingIds(userId, maxCount);
  return ids.map((id) => ({ uid: id, targetId: id }));
}

/**
 * Resolves a list of UIDs into rich `FollowUserSummary` objects for Followers / Following modals.
 */
export async function getUsersByIds(
  uids: string[],
  maxCount = 50
): Promise<FollowUserSummary[]> {
  if (!uids || uids.length === 0) return [];
  const cleanUids = Array.from(new Set(uids.filter(Boolean))).slice(0, maxCount);
  const profilesMap: Map<string, PublicProfile> = await getPublicProfiles(cleanUids);

  return cleanUids.map((uid) => {
    const p = profilesMap.get(uid);
    return {
      uid,
      displayName: p?.displayName || 'Student',
      username: p?.username,
      avatar: p?.equippedAvatar || resolveCosmeticItemId(p?.avatar, 'avatar'),
      avatarKey: p?.avatarKey,
      avatarVariant: p?.avatarVariant,
      avatarUrl: p?.equippedAvatar || resolveCosmeticItemId(p?.avatar, 'avatar'),
      photoURL: null,
      equippedAvatar: p?.equippedAvatar || resolveCosmeticItemId(p?.avatar, 'avatar') || null,
      frame: p?.equippedFrame || p?.frame || null,
      nameplate: p?.equippedNameplate || p?.nameplate || null,
      banner: p?.equippedBanner || p?.banner || null,
      role: p?.role || 'student',
      customRole: p?.customRole,
      targetUniversity: p?.targetUniversity,
      board: p?.board,
      shortId: p?.shortId || uid.slice(0, 6).toUpperCase(),
      badges: p?.badges || [],
    };
  });
}

/**
 * Fetches accurate follower and following counts strictly from the single canonical
 * Firestore `follows` collection — read-only (zero silent background writes) and
 * guaranteed to match `getFollowerIds` / `getFollowingIds`.
 */
export async function getFollowCounts(
  userId: string,
  _seedUserData?: Record<string, any> | null,
  _seedPublicData?: Record<string, any> | null,
  options?: { forceRefresh?: boolean }
): Promise<{ followersCount: number; followingCount: number }> {
  if (!userId) return { followersCount: 0, followingCount: 0 };

  if (!options?.forceRefresh) {
    const cached = followCountsMemoryCache.get(userId);
    if (cached && Date.now() - cached.ts < 15_000) {
      return {
        followersCount: cached.followersCount,
        followingCount: cached.followingCount,
      };
    }
  }

  const [followerIds, followingIds] = await Promise.all([
    getFollowerIds(userId, DEFAULT_CANONICAL_FOLLOW_LIMIT),
    getFollowingIds(userId, DEFAULT_CANONICAL_FOLLOW_LIMIT, { forceRefresh: true }),
  ]);

  const followersCount = followerIds.length;
  const followingCount = followingIds.length;

  updateNotificationStoreFollowingIds(userId, new Set(followingIds));
  followCountsMemoryCache.set(userId, {
    followersCount,
    followingCount,
    ts: Date.now(),
  });

  return { followersCount, followingCount };
}

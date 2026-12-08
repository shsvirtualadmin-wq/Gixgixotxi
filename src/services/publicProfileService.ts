import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  documentId,
  serverTimestamp,
  limit,
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { sanitizeStudentDisplayName } from '@/utils/privacy';
import { resolveCosmeticItemId } from '@/components/ui/BoardlyAvatar';
import { normalizeFrameId, resolveSafeAvatarUrl } from '@/lib/userAvatarSerializer';
import { canUseCustomMedia, sanitizeCustomMediaUrl } from '@/lib/userMedia';
import { SUPER_ADMIN_UID, SUPER_ADMIN_NAME, isAdminAccount } from '@/constants/superAdmin';
import { BOARDLY_BOT_ACCOUNTS } from '@/config/botsConfig';
import { resolveUnifiedPlanStatus } from '@/config/plans';
import { getSubscriptionPlan, isExaminerUser, isSuperAdminUser } from '@/lib/planTier';
import {
  DEFAULT_PRO_BADGE_DESIGN,
  isValidProBadgeDesign,
  normalizeProBadgeDesign,
} from '@/lib/proBadgeDesigns';
import { resolvePlusBadgeId, resolveSafePlusBadgeId } from '@/lib/plusBadgeDesigns';
import { getDisplayName, getRawUsername } from '@/utils/displayName';
import type { PublicProfile as BasePublicProfile } from '@/types';

export interface PublicProfile extends BasePublicProfile {
  usernameLower?: string;
  isVerified?: boolean;
  isExaminer?: boolean;
  isCaptain?: boolean;
  captainStatus?: string | null;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
  isPro?: boolean;
  isPlus?: boolean;
  isMax?: boolean;
  isPremium?: boolean;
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
  board?: string | null;
  grade?: string | number | null;
  targetUniversity?: string | null;
  equippedAvatar?: string | null;
  equippedFrame?: string | null;
  equippedNameplate?: string | null;
  equippedBanner?: string | null;
  equippedEffect?: string | null;
  equippedStreakBadges?: string[];
  proBadge?: string | null;
  plusBadge?: number | null;
  plus_badge_design?: number | null;
  plus_badge_visible?: boolean;
  plus_badge_id?: number | null;
}

export type PublicUserProfile = PublicProfile;

const SESSION_CACHE_PREFIX = 'boardly_pub_prof_v4_';
const CACHE_TTL_MS = 20 * 1000; // Short 20s TTL so live profile updates propagate quickly

// Layer 1: In-memory cache
const memoryCache = new Map<string, { profile: PublicProfile; timestamp: number }>();

// Layer 2: In-flight promise deduplication
const inFlightRequests = new Map<string, Promise<PublicProfile | null>>();

// Layer 3: Real-time client pub/sub for instant UI updates across all components
const profileListeners = new Map<string, Set<(profile: PublicProfile) => void>>();
const globalProfileListeners = new Set<(uid: string, profile: PublicProfile) => void>();

export function subscribePublicProfile(
  uid: string | null | undefined,
  listener: (profile: PublicProfile) => void
): () => void {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return () => {};
  let set = profileListeners.get(cleanUid);
  if (!set) {
    set = new Set();
    profileListeners.set(cleanUid, set);
  }
  set.add(listener);
  const cached = memoryCache.get(cleanUid)?.profile;
  if (cached) {
    try {
      listener(cached);
    } catch {
      // Ignore listener error
    }
  }
  return () => {
    const currentSet = profileListeners.get(cleanUid);
    if (currentSet) {
      currentSet.delete(listener);
      if (currentSet.size === 0) {
        profileListeners.delete(cleanUid);
      }
    }
  };
}

export function subscribeAllPublicProfiles(
  listener: (uid: string, profile: PublicProfile) => void
): () => void {
  globalProfileListeners.add(listener);
  return () => {
    globalProfileListeners.delete(listener);
  };
}

function notifyProfileListeners(uid: string, profile: PublicProfile): void {
  const set = profileListeners.get(uid);
  if (set) {
    set.forEach((fn) => {
      try {
        fn(profile);
      } catch {
        // Ignore
      }
    });
  }
  globalProfileListeners.forEach((fn) => {
    try {
      fn(uid, profile);
    } catch {
      // Ignore
    }
  });
}

function isLikelyHttpOrPathUrl(val?: unknown): val is string {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed === 'none' || trimmed === 'null' || trimmed === 'undefined') {
    return false;
  }
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  );
}

function getFromSessionCache(uid: string): PublicProfile | null {
  try {
    const raw = sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (Date.now() - (parsed.timestamp || 0) > CACHE_TTL_MS) {
      sessionStorage.removeItem(`${SESSION_CACHE_PREFIX}${uid}`);
      return null;
    }
    return parsed.profile as PublicProfile;
  } catch {
    return null;
  }
}

function saveToCaches(uid: string, profile: PublicProfile, notify = true): void {
  const entry = { profile, timestamp: Date.now() };
  memoryCache.set(uid, entry);
  try {
    sessionStorage.setItem(`${SESSION_CACHE_PREFIX}${uid}`, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
  if (notify) {
    notifyProfileListeners(uid, profile);
  }
}

export function broadcastPublicProfileUpdate(
  uid: string,
  partial: Partial<PublicProfile> & Record<string, any>
): PublicProfile | null {
  if (!uid) return null;
  const existing = memoryCache.get(uid)?.profile || getFromSessionCache(uid) || null;
  const merged = normalizePublicProfileDoc(
    uid,
    { ...(existing || {}), ...partial },
    { ...(existing || {}), ...partial },
    partial.equipped ? { equipped: partial.equipped } : null
  );
  if (partial.displayName) {
    merged.displayName = String(partial.displayName).trim();
  }
  if (partial.username) {
    merged.username = String(partial.username).trim();
    merged.usernameLower = merged.username.toLowerCase();
  }
  if (partial.bio !== undefined) merged.bio = String(partial.bio ?? '');
  if (partial.status !== undefined) merged.status = String(partial.status ?? '');
  if (partial.accent !== undefined) merged.accent = String(partial.accent || '#D71921');
  if ('plus_badge_design' in partial) {
    merged.plus_badge_design =
      partial.plus_badge_design === null ? null : resolvePlusBadgeId(partial.plus_badge_design);
  }
  if ('plus_badge_visible' in partial && typeof partial.plus_badge_visible === 'boolean') {
    merged.plus_badge_visible = partial.plus_badge_visible;
  }
  if ('plus_badge_id' in partial) {
    merged.plus_badge_id =
      partial.plus_badge_id === null ? null : resolvePlusBadgeId(partial.plus_badge_id);
  }
  if ('plusBadge' in partial) {
    merged.plusBadge =
      partial.plusBadge === null || partial.plusBadge === undefined
        ? null
        : resolvePlusBadgeId(partial.plusBadge);
  }
  if ('proBadge' in partial) {
    if (!partial.proBadge) {
      merged.proBadge = null;
    } else if (isValidProBadgeDesign(partial.proBadge)) {
      merged.proBadge = normalizeProBadgeDesign(partial.proBadge);
    } else {
      merged.proBadge = null;
    }
  }
  if ('banner' in partial || (partial.equipped && 'banner' in partial.equipped)) {
    const nextBanner = partial.banner !== undefined ? partial.banner : partial.equipped?.banner ?? null;
    merged.banner = nextBanner;
    merged.equipped = {
      ...(merged.equipped || { effect: null, frame: null, nameplate: null, avatar: null, banner: null }),
      banner: nextBanner,
    };
  }
  if ('nameplate' in partial || (partial.equipped && 'nameplate' in partial.equipped)) {
    const nextNameplate =
      partial.nameplate !== undefined ? partial.nameplate : partial.equipped?.nameplate ?? null;
    merged.nameplate = nextNameplate;
    merged.equipped = {
      ...(merged.equipped || { effect: null, frame: null, nameplate: null, avatar: null, banner: null }),
      nameplate: nextNameplate,
    };
  }
  if ('avatar' in partial || 'equippedAvatar' in partial || (partial.equipped && 'avatar' in partial.equipped)) {
    const nextAvatar =
      partial.equipped && 'avatar' in partial.equipped
        ? partial.equipped.avatar ?? null
        : partial.equippedAvatar !== undefined
        ? partial.equippedAvatar
        : partial.avatar ?? null;
    const cosmeticAvatar = resolveCosmeticItemId(nextAvatar, 'avatar');
    const safeUploadedUrl = resolveSafeAvatarUrl(
      partial.avatarUrl ?? partial.avatar_url ?? nextAvatar ?? partial.photoURL
    );
    merged.equippedAvatar = cosmeticAvatar;
    merged.avatar = cosmeticAvatar || safeUploadedUrl || null;
    merged.avatarUrl = safeUploadedUrl || cosmeticAvatar || null;
    merged.photoURL = safeUploadedUrl || null;
    merged.equipped = {
      ...(merged.equipped || { effect: null, frame: null, nameplate: null, avatar: null, banner: null }),
      avatar: cosmeticAvatar,
    };
  } else if ('avatarUrl' in partial || 'avatar_url' in partial || 'photoURL' in partial) {
    const safeUploadedUrl = resolveSafeAvatarUrl(
      partial.avatarUrl ?? partial.avatar_url ?? partial.photoURL
    );
    merged.avatarUrl = safeUploadedUrl || merged.equippedAvatar || null;
    merged.photoURL = safeUploadedUrl || null;
    if (!merged.equippedAvatar) {
      merged.avatar = safeUploadedUrl || null;
    }
  }
  if (
    'bannerUrl' in partial ||
    'banner_url' in partial ||
    'customBannerUrl' in partial ||
    'banner' in partial ||
    'equippedBanner' in partial ||
    (partial.equipped && 'banner' in partial.equipped)
  ) {
    const rawBanner =
      (partial as any).customBannerUrl ??
      (partial as any).bannerUrl ??
      (partial as any).banner_url ??
      partial.equippedBanner ??
      partial.banner ??
      partial.equipped?.banner ??
      null;
    const safeBannerUrl = sanitizeCustomMediaUrl(rawBanner);
    (merged as any).bannerUrl = safeBannerUrl;
    (merged as any).customBannerUrl = safeBannerUrl;
    merged.equippedBanner = safeBannerUrl;
    merged.banner = safeBannerUrl;
    merged.equipped = {
      ...(merged.equipped || { effect: null, frame: null, nameplate: null, avatar: null, banner: null }),
      banner: safeBannerUrl,
    };
  }
  if ('frame' in partial || 'equippedFrame' in partial || (partial.equipped && 'frame' in partial.equipped)) {
    const rawFrame =
      partial.equipped && 'frame' in partial.equipped
        ? partial.equipped.frame ?? null
        : partial.equippedFrame !== undefined
        ? partial.equippedFrame
        : partial.frame ?? null;
    const nextFrame = resolveCosmeticItemId(normalizeFrameId(rawFrame), 'frame');
    merged.frame = nextFrame;
    merged.equippedFrame = nextFrame;
    merged.equipped = {
      ...(merged.equipped || { effect: null, frame: null, nameplate: null, avatar: null, banner: null }),
      frame: nextFrame,
    };
  }
  if ('effectId' in partial || (partial.equipped && 'effect' in partial.equipped)) {
    const nextEffect =
      partial.effectId !== undefined ? partial.effectId : partial.equipped?.effect ?? null;
    merged.effectId = nextEffect;
    merged.equipped = {
      ...(merged.equipped || { effect: null, frame: null, nameplate: null, avatar: null, banner: null }),
      effect: nextEffect,
    };
  }
  saveToCaches(uid, merged, true);
  return merged;
}

export interface SaveProfileD1Result {
  uid: string;
  username: string;
  usernameLower: string;
  display_name: string;
  displayName: string;
  avatar: string;
  frame: string | null;
  role: string;
  customRole: string | null;
  bio: string;
  status: string;
  accent: string;
  updatedAt: number;
}

export class ProfileSaveError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ProfileSaveError';
    this.status = status;
  }
}

/**
 * Server-enforced profile save. Throws ProfileSaveError with HTTP status (e.g. 403/409/400)
 * when the backend rejects a role change, reserved name, duplicate username, or validation error.
 */
export async function saveProfileToD1Backend(
  uid: string,
  data: Record<string, any>
): Promise<SaveProfileD1Result> {
  if (!uid) {
    throw new ProfileSaveError('Missing user uid.', 400);
  }
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  const guestSession = (() => {
    try {
      return localStorage.getItem('boardly_guest_session_token') || '';
    } catch {
      return '';
    }
  })();

  const equippedAvatar = resolveCosmeticItemId(
    data.equipped?.avatar ?? data.equippedAvatar ?? data.avatar,
    'avatar'
  );
  const equippedFrame = resolveCosmeticItemId(
    data.equipped?.frame ?? data.equippedFrame ?? data.frame,
    'frame'
  );

  const payload: Record<string, any> = {
    uid,
    strictValidation: true,
  };
  if (data.username !== undefined) payload.username = data.username;
  if (data.display_name !== undefined || data.displayName !== undefined) {
    const dn = data.display_name ?? data.displayName;
    payload.display_name = dn;
    payload.displayName = dn;
  }
  if (data.avatar !== undefined || data.equippedAvatar !== undefined) {
    payload.avatar = equippedAvatar !== undefined ? equippedAvatar : data.avatar;
  }
  if (data.frame !== undefined || data.equippedFrame !== undefined) {
    payload.frame = equippedFrame !== undefined ? equippedFrame : data.frame;
  }
  if (data.bio !== undefined) payload.bio = data.bio;
  if (data.status !== undefined) payload.status = data.status;
  if (data.accent !== undefined) payload.accent = data.accent;
  if (data.role !== undefined) payload.role = data.role;
  if (data.customRole !== undefined) payload.customRole = data.customRole;

  const res = await fetch('/api/auth/profile-sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(guestSession ? { 'X-Guest-Session': guestSession } : {}),
      'X-User-Uid': uid,
    },
    credentials: 'same-origin',
    body: JSON.stringify(payload),
  });

  const body = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || body?.ok === false) {
    throw new ProfileSaveError(
      body?.error || 'Failed to save profile changes.',
      res.status || 500
    );
  }
  return body.profile as SaveProfileD1Result;
}

export async function syncProfileToD1Backend(
  uid: string,
  data: Record<string, any>
): Promise<void> {
  if (!uid) return;
  try {
    const token = await auth.currentUser?.getIdToken().catch(() => null);
    const guestSession = (() => {
      try {
        return localStorage.getItem('boardly_guest_session_token') || '';
      } catch {
        return '';
      }
    })();
    const uploadedAvatarUrl = sanitizeCustomMediaUrl(
      data.customAvatarUrl ?? data.avatarUrl ?? data.avatar_url ?? data.photoURL
    );
    const equippedAvatar = resolveCosmeticItemId(
      data.equipped?.avatar ?? data.equippedAvatar ?? data.avatar,
      'avatar'
    );
    const avatarPayload =
      equippedAvatar ?? uploadedAvatarUrl ?? undefined;
    const equippedFrame = resolveCosmeticItemId(
      data.equipped?.frame ?? data.equippedFrame ?? data.frame,
      'frame'
    );
    const equippedBanner =
      data.equipped?.banner ?? data.equippedBanner ?? data.banner;
    const equippedNameplate =
      data.equipped?.nameplate ?? data.equippedNameplate ?? data.nameplate;
    const equippedEffect =
      data.equipped?.effect ?? data.equippedEffect ?? data.effectId ?? data.effect;
    await fetch('/api/auth/profile-sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(guestSession ? { 'X-Guest-Session': guestSession } : {}),
        'X-User-Uid': uid,
      },
      body: JSON.stringify({
        uid,
        username: data.username || undefined,
        display_name: data.display_name || data.displayName || undefined,
        displayName: data.display_name || data.displayName || undefined,
        avatar: avatarPayload,
        ...(uploadedAvatarUrl
          ? {
              avatarUrl: uploadedAvatarUrl,
              avatar_url: uploadedAvatarUrl,
              customAvatarUrl: uploadedAvatarUrl,
              photoURL: uploadedAvatarUrl,
            }
          : {}),
        frame: equippedFrame !== undefined ? equippedFrame : undefined,
        banner: equippedBanner !== undefined ? equippedBanner : undefined,
        nameplate: equippedNameplate !== undefined ? equippedNameplate : undefined,
        effect: equippedEffect !== undefined ? equippedEffect : undefined,
        bio: data.bio !== undefined ? data.bio : undefined,
        status: data.status !== undefined ? data.status : undefined,
        accent: data.accent !== undefined ? data.accent : undefined,
        ...(data.role !== undefined ? { role: data.role } : {}),
        ...(data.customRole !== undefined ? { customRole: data.customRole } : {}),
      }),
    });
  } catch {
    // Non-fatal network error
  }
}

export function getCachedPublicProfile(uid?: string | null): PublicProfile | null {
  if (!uid) return null;
  const mem = memoryCache.get(uid);
  if (mem && Date.now() - mem.timestamp < CACHE_TTL_MS) {
    return mem.profile;
  }
  const sess = getFromSessionCache(uid);
  if (sess) {
    memoryCache.set(uid, { profile: sess, timestamp: Date.now() });
    return sess;
  }
  return null;
}

export function invalidatePublicProfileCache(uid?: string): void {
  if (!uid) {
    memoryCache.clear();
    return;
  }
  memoryCache.delete(uid);
  inFlightRequests.delete(uid);
  try {
    sessionStorage.removeItem(`${SESSION_CACHE_PREFIX}${uid}`);
  } catch {
    // Ignore
  }
}

export function normalizePublicProfileDoc(
  uid: string,
  pubData?: Record<string, any> | null,
  uData?: Record<string, any> | null,
  walletData?: Record<string, any> | null
): PublicProfile {
  const p = pubData || {};
  const u = uData || {};
  const w = walletData || {};
  const wEquipped = w.equipped || {};
  const botMatch = BOARDLY_BOT_ACCOUNTS.find((b) => b.uid === uid);

  // Resolve canonical role across uData, d1Role, and publicProfiles without letting
  // a default 'student' value shadow a higher role ('examiner', 'captain', 'admin', 'superadmin').
  const pickRole = (...candidates: unknown[]): string => {
    const cleaned = candidates
      .map((c) => (typeof c === 'string' ? c.trim().toLowerCase() : ''))
      .filter(Boolean);
    const privileged = cleaned.find(
      (r) =>
        r === 'superadmin' ||
        r === 'super_admin' ||
        r === 'admin' ||
        r === 'examiner' ||
        r === 'captain' ||
        r === 'boardly_examiner' ||
        r === 'nakama_captain' ||
        r === 'teacher' ||
        r === 'bot'
    );
    return privileged || cleaned[0] || '';
  };

  const rawResolvedRole = pickRole(u.role, p.d1Role, p.role);
  const resolvedRole =
    rawResolvedRole ||
    (uid === SUPER_ADMIN_UID ? 'superadmin' : botMatch ? 'bot' : 'student');
  const isSuperAdmin =
    resolvedRole === 'superadmin' ||
    resolvedRole === 'super_admin' ||
    u.isSuperAdmin === true ||
    p.isSuperAdmin === true ||
    isAdminAccount(uid);
  const isAdminFlag =
    isSuperAdmin ||
    resolvedRole === 'admin' ||
    u.isAdmin === true ||
    p.isAdmin === true ||
    isSuperAdminUser({ role: resolvedRole, isAdmin: u.isAdmin ?? p.isAdmin, isSuperAdmin });
  const resolvedCaptainStatus =
    u.captainStatus ?? u.captain_status ?? p.captainStatus ?? p.captain_status ?? null;
  const resolvedIsExaminer = Boolean(
    u.isExaminer === true ||
      p.isExaminer === true ||
      u.isCaptain === true ||
      p.isCaptain === true ||
      isExaminerUser({
        role: resolvedRole,
        isExaminer: u.isExaminer ?? p.isExaminer,
        isCaptain: u.isCaptain ?? p.isCaptain,
        captainStatus: resolvedCaptainStatus,
      })
  );

  const shortId =
    u.studentId ||
    u.shortId ||
    p.studentId ||
    p.shortId ||
    botMatch?.shortId ||
    uid.slice(0, 6).toUpperCase();
  const resolvedUsername = u.username || p.username || botMatch?.username || undefined;
  const displayName = getDisplayName(
    {
      display_name: u.display_name || p.display_name || u.displayName || p.displayName,
      realName: u.realName || p.realName || u.name || p.name || botMatch?.displayName,
      username: resolvedUsername,
    },
    isSuperAdmin ? SUPER_ADMIN_NAME : 'Student'
  );

  const avatarCandidates = [
    u.equipped?.avatar,
    u.equippedAvatar,
    p.equippedAvatar,
    p.equipped?.avatar,
    wEquipped.avatar,
    w.equippedAvatar,
    w.avatar,
    u.avatar,
    p.avatar,
    u.avatarId,
    p.avatarId,
    u.avatarUrl,
    p.avatarUrl,
    botMatch?.equippedAvatar,
  ];

  let equippedAvatar: string | null = null;
  for (const cand of avatarCandidates) {
    const cosmeticId = resolveCosmeticItemId(cand, 'avatar');
    if (cosmeticId) {
      equippedAvatar = cosmeticId;
      break;
    }
  }

  // Preserve safe non-Google uploaded avatar URLs (e.g. R2 /api/r2/avatars/...) while blocking Google OAuth photos
  const uploadedAvatarCandidates = [
    u.avatar_url,
    p.avatar_url,
    u.avatarUrl,
    p.avatarUrl,
    u.avatar,
    p.avatar,
    u.photoURL,
    p.photoURL,
  ];
  let uploadedAvatarUrl: string | null = null;
  for (const cand of uploadedAvatarCandidates) {
    const safe = resolveSafeAvatarUrl(cand);
    if (safe) {
      uploadedAvatarUrl = safe;
      break;
    }
  }

  const resolvedAvatarUrl: string | null = uploadedAvatarUrl || equippedAvatar;
  const resolvedPhotoURL: string | null = uploadedAvatarUrl;

  const frameCandidates = [
    u.equipped?.frame,
    u.equippedFrame,
    p.equippedFrame,
    p.equipped?.frame,
    wEquipped.frame,
    w.equippedFrame,
    w.frame,
    u.frame,
    p.frame,
    u.frameId,
    p.frameId,
    botMatch?.frame,
  ];

  let equippedFrame: string | null = null;
  for (const cand of frameCandidates) {
    const cosmeticFrameId = resolveCosmeticItemId(normalizeFrameId(cand), 'frame');
    if (cosmeticFrameId) {
      equippedFrame = cosmeticFrameId;
      break;
    }
  }

  const equippedNameplate =
    u.equipped?.nameplate ||
    u.equippedNameplate ||
    p.equippedNameplate ||
    p.equipped?.nameplate ||
    wEquipped.nameplate ||
    w.equippedNameplate ||
    u.nameplate ||
    p.nameplate ||
    null;

  const rawBannerCandidates = [
    u.customBannerUrl,
    p.customBannerUrl,
    u.bannerUrl,
    u.banner_url,
    p.bannerUrl,
    p.banner_url,
    u.equipped?.banner,
    u.equippedBanner,
    p.equippedBanner,
    p.equipped?.banner,
    wEquipped.banner,
    w.equippedBanner,
    u.banner,
    p.banner,
  ];
  let uploadedBannerUrl: string | null = null;
  for (const cand of rawBannerCandidates) {
    const safe = sanitizeCustomMediaUrl(cand);
    if (safe) {
      uploadedBannerUrl = safe;
      break;
    }
  }
  const equippedBanner = uploadedBannerUrl;

  const equippedEffect =
    u.equipped?.effect ||
    u.equippedEffect ||
    p.equippedEffect ||
    p.equipped?.effect ||
    wEquipped.effect ||
    w.equippedEffect ||
    u.effectId ||
    p.effectId ||
    null;

  const rawBadges =
    Array.isArray(u.badges) && u.badges.length > 0
      ? u.badges
      : Array.isArray(p.badges)
      ? p.badges
      : [];

  const equippedStreakBadges =
    Array.isArray(u.equippedStreakBadges) && u.equippedStreakBadges.length > 0
      ? u.equippedStreakBadges
      : Array.isArray(p.equippedStreakBadges) && p.equippedStreakBadges.length > 0
      ? p.equippedStreakBadges
      : [];

  const stats = {
    streak: Number(u.streak ?? p.stats?.streak ?? p.publicStats?.streak ?? 0),
    longestStreak: Number(u.longestStreak ?? p.stats?.longestStreak ?? u.streak ?? 0),
    mcqs: Number(u.totalQuestionsSolved ?? u.mcqsSolved ?? p.stats?.mcqs ?? p.publicStats?.score ?? 0),
    accuracy: Number(u.accuracy ?? p.stats?.accuracy ?? 0),
    score: Number(u.score ?? p.publicStats?.score ?? 0),
    totalQuestionsSolved: Number(u.totalQuestionsSolved ?? p.stats?.mcqs ?? 0),
  };

  const resolvedPlanInput = {
    uid,
    email: u.email || p.email || null,
    role: resolvedRole,
    isAdmin: isAdminFlag,
    isSuperAdmin,
    isExaminer: resolvedIsExaminer,
    isCaptain: resolvedIsExaminer,
    captainStatus: resolvedCaptainStatus,
    isGuest: Boolean(
      u.isGuest ||
        p.isGuest ||
        u.account_type === 'guest' ||
        p.account_type === 'guest' ||
        uid.startsWith('guest_')
    ),
    plan: u.plan ?? p.plan ?? null,
    planTier: u.planTier ?? u.plan_tier ?? p.planTier ?? p.plan_tier ?? null,
    isPremium: u.isPremium ?? u.is_premium ?? p.isPremium ?? p.is_premium ?? null,
    isPro: u.isPro ?? u.is_pro ?? p.isPro ?? p.is_pro ?? null,
    isPlus: u.isPlus ?? u.is_plus ?? p.isPlus ?? p.is_plus ?? null,
    isMax: u.isMax ?? u.is_max ?? p.isMax ?? p.is_max ?? null,
    proPlanId: u.proPlanId ?? u.pro_plan_id ?? p.proPlanId ?? p.pro_plan_id ?? null,
    plusPlanId: u.plusPlanId ?? u.plus_plan_id ?? p.plusPlanId ?? p.plus_plan_id ?? null,
    maxPlanId: u.maxPlanId ?? u.max_plan_id ?? p.maxPlanId ?? p.max_plan_id ?? null,
    planId: u.planId ?? u.plan_id ?? p.planId ?? p.plan_id ?? null,
    planStartedAt: u.planStartedAt ?? u.plan_started_at ?? p.planStartedAt ?? p.plan_started_at,
    updatedAt: u.updatedAt ?? u.updated_at ?? p.updatedAt ?? p.updated_at,
    planExpiresAt:
      u.planExpiresAt ??
      u.plan_expires_at ??
      p.planExpiresAt ??
      p.plan_expires_at ??
      p.verifiedBadges?.proUntil,
    premiumExpiresAt:
      u.premiumExpiresAt ?? u.premium_expires_at ?? p.premiumExpiresAt ?? p.premium_expires_at,
    proUntil: u.proUntil ?? u.pro_until ?? p.proUntil ?? p.pro_until ?? p.verifiedBadges?.proUntil,
    plusUntil:
      u.plusUntil ?? u.plus_until ?? p.plusUntil ?? p.plus_until ?? p.verifiedBadges?.plusUntil,
    maxUntil:
      u.maxUntil ?? u.max_until ?? p.maxUntil ?? p.max_until ?? p.verifiedBadges?.maxUntil,
    premiumSource: u.premiumSource ?? u.premium_source ?? p.premiumSource ?? p.premium_source ?? null,
  };

  const unifiedPlan = resolveUnifiedPlanStatus(resolvedPlanInput);
  const resolvedSubscriptionPlan = botMatch ? 'free' : getSubscriptionPlan(resolvedPlanInput);

  return {
    uid,
    displayName,
    studentId: shortId,
    shortId,
    username: u.username || p.username || botMatch?.username || undefined,
    usernameLower:
      u.usernameLower ||
      p.usernameLower ||
      (u.username || p.username || botMatch?.username
        ? String(u.username || p.username || botMatch?.username).toLowerCase()
        : undefined),
    role: resolvedRole,
    customRole: p.d1CustomRole || p.customRole || u.customRole || undefined,
    isVerified: Boolean(
      isSuperAdmin || u.isVerified || p.isVerified || u.verified || p.verified
    ),
    isExaminer: resolvedIsExaminer,
    isCaptain: resolvedIsExaminer,
    captainStatus: resolvedCaptainStatus,
    isAdmin: isAdminFlag,
    isSuperAdmin,
    isPro: resolvedSubscriptionPlan === 'pro',
    isPlus: resolvedSubscriptionPlan === 'plus',
    isMax: resolvedSubscriptionPlan === 'max',
    isPremium: resolvedSubscriptionPlan !== 'free',
    proPlanId: resolvedPlanInput.proPlanId,
    plusPlanId: resolvedPlanInput.plusPlanId,
    maxPlanId: resolvedPlanInput.maxPlanId,
    planId: resolvedPlanInput.planId,
    proUntil: resolvedPlanInput.proUntil ?? null,
    plusUntil: resolvedPlanInput.plusUntil ?? null,
    maxUntil: resolvedPlanInput.maxUntil ?? null,
    planExpiresAt: resolvedPlanInput.planExpiresAt ?? null,
    premiumExpiresAt: resolvedPlanInput.premiumExpiresAt ?? null,
    premiumSource: resolvedPlanInput.premiumSource,
    board: u.board || p.board || botMatch?.board || undefined,
    grade: u.grade || p.grade || u.class || p.class || botMatch?.grade || undefined,
    targetUniversity:
      u.targetUniversity || p.targetUniversity || botMatch?.targetUniversity || undefined,
    bio: u.bio ?? p.bio ?? botMatch?.bio ?? '',
    status: u.status ?? p.status ?? '',
    accent: u.accent || p.accent || '#D71921',
    memberSince: u.createdAt || p.memberSince || null,
    crewName: u.crewName || p.crewName || null,
    lastActiveAt: u.lastActiveDate || p.lastActiveAt || null,
    stats,
    publicStats: stats,
    avatar: (() => {
      const eligible = canUseCustomMedia(
        {
          uid,
          plan: resolvedSubscriptionPlan,
          planTier: resolvedSubscriptionPlan,
          role: resolvedRole,
          isAdmin: isAdminFlag,
          isSuperAdmin,
        },
        { planTier: resolvedSubscriptionPlan, isAdmin: isAdminFlag || isSuperAdmin }
      );
      return eligible ? uploadedAvatarUrl || null : null;
    })(),
    avatarKey: u.avatarKey || p.avatarKey || wEquipped.avatarKey || null,
    avatarVariant: u.avatarVariant || p.avatarVariant || wEquipped.avatarVariant || null,
    avatarUrl: (() => {
      const eligible = canUseCustomMedia(
        {
          uid,
          plan: resolvedSubscriptionPlan,
          planTier: resolvedSubscriptionPlan,
          role: resolvedRole,
          isAdmin: isAdminFlag,
          isSuperAdmin,
        },
        { planTier: resolvedSubscriptionPlan, isAdmin: isAdminFlag || isSuperAdmin }
      );
      return eligible ? uploadedAvatarUrl || null : null;
    })(),
    photoURL: (() => {
      const eligible = canUseCustomMedia(
        {
          uid,
          plan: resolvedSubscriptionPlan,
          planTier: resolvedSubscriptionPlan,
          role: resolvedRole,
          isAdmin: isAdminFlag,
          isSuperAdmin,
        },
        { planTier: resolvedSubscriptionPlan, isAdmin: isAdminFlag || isSuperAdmin }
      );
      return eligible ? resolvedPhotoURL : null;
    })(),
    bannerUrl: (() => {
      const eligible = canUseCustomMedia(
        {
          uid,
          plan: resolvedSubscriptionPlan,
          planTier: resolvedSubscriptionPlan,
          role: resolvedRole,
          isAdmin: isAdminFlag,
          isSuperAdmin,
        },
        { planTier: resolvedSubscriptionPlan, isAdmin: isAdminFlag || isSuperAdmin }
      );
      return eligible ? equippedBanner : null;
    })(),
    customBannerUrl: (() => {
      const eligible = canUseCustomMedia(
        {
          uid,
          plan: resolvedSubscriptionPlan,
          planTier: resolvedSubscriptionPlan,
          role: resolvedRole,
          isAdmin: isAdminFlag,
          isSuperAdmin,
        },
        { planTier: resolvedSubscriptionPlan, isAdmin: isAdminFlag || isSuperAdmin }
      );
      return eligible ? equippedBanner : null;
    })(),
    equippedAvatar,
    equippedFrame,
    equippedNameplate,
    equippedBanner: (() => {
      const eligible = canUseCustomMedia(
        {
          uid,
          plan: resolvedSubscriptionPlan,
          planTier: resolvedSubscriptionPlan,
          role: resolvedRole,
          isAdmin: isAdminFlag,
          isSuperAdmin,
        },
        { planTier: resolvedSubscriptionPlan, isAdmin: isAdminFlag || isSuperAdmin }
      );
      return eligible ? equippedBanner : null;
    })(),
    equippedEffect,
    frame: equippedFrame,
    nameplate: equippedNameplate,
    banner: (() => {
      const eligible = canUseCustomMedia(
        {
          uid,
          plan: resolvedSubscriptionPlan,
          planTier: resolvedSubscriptionPlan,
          role: resolvedRole,
          isAdmin: isAdminFlag,
          isSuperAdmin,
        },
        { planTier: resolvedSubscriptionPlan, isAdmin: isAdminFlag || isSuperAdmin }
      );
      return eligible ? equippedBanner : null;
    })(),
    effectId: equippedEffect,
    equipped: {
      avatar: equippedAvatar,
      frame: equippedFrame,
      nameplate: equippedNameplate,
      banner: (() => {
        const eligible = canUseCustomMedia(
          {
            uid,
            plan: resolvedSubscriptionPlan,
            planTier: resolvedSubscriptionPlan,
            role: resolvedRole,
            isAdmin: isAdminFlag,
            isSuperAdmin,
          },
          { planTier: resolvedSubscriptionPlan, isAdmin: isAdminFlag || isSuperAdmin }
        );
        return eligible ? equippedBanner : null;
      })(),
      effect: equippedEffect,
    },
    badges: rawBadges,
    equippedStreakBadges,
    followersCount:
      typeof p.followersCount === 'number'
        ? Math.max(0, p.followersCount)
        : typeof u.followersCount === 'number'
        ? Math.max(0, u.followersCount)
        : 0,
    followingCount:
      typeof p.followingCount === 'number'
        ? Math.max(0, p.followingCount)
        : typeof u.followingCount === 'number'
        ? Math.max(0, u.followingCount)
        : 0,
    plan: resolvedSubscriptionPlan,
    planTier: resolvedSubscriptionPlan,
    plus_badge_design: (() => {
      if (uid.startsWith('guest_') || botMatch) return null;
      if (Object.prototype.hasOwnProperty.call(u, 'plus_badge_design')) {
        return u.plus_badge_design === null ? null : resolvePlusBadgeId(u.plus_badge_design);
      }
      if (Object.prototype.hasOwnProperty.call(p, 'plus_badge_design')) {
        return p.plus_badge_design === null ? null : resolvePlusBadgeId(p.plus_badge_design);
      }
      if (Object.prototype.hasOwnProperty.call(u, 'plus_badge_id')) {
        return u.plus_badge_id === null ? null : resolvePlusBadgeId(u.plus_badge_id);
      }
      if (Object.prototype.hasOwnProperty.call(p, 'plus_badge_id')) {
        return p.plus_badge_id === null ? null : resolvePlusBadgeId(p.plus_badge_id);
      }
      if (Object.prototype.hasOwnProperty.call(p, 'plusBadge') && p.plusBadge != null) {
        return resolvePlusBadgeId(p.plusBadge);
      }
      return null;
    })(),
    plus_badge_visible: (() => {
      if (typeof u.plus_badge_visible === 'boolean') return u.plus_badge_visible;
      if (typeof p.plus_badge_visible === 'boolean') return p.plus_badge_visible;
      return true;
    })(),
    plus_badge_id: (() => {
      if (uid.startsWith('guest_') || botMatch) return null;
      if (Object.prototype.hasOwnProperty.call(u, 'plus_badge_id')) {
        return u.plus_badge_id === null ? null : resolvePlusBadgeId(u.plus_badge_id);
      }
      if (Object.prototype.hasOwnProperty.call(u, 'plus_badge_design')) {
        return u.plus_badge_design === null ? null : resolvePlusBadgeId(u.plus_badge_design);
      }
      if (Object.prototype.hasOwnProperty.call(p, 'plus_badge_id')) {
        return p.plus_badge_id === null ? null : resolvePlusBadgeId(p.plus_badge_id);
      }
      if (Object.prototype.hasOwnProperty.call(p, 'plus_badge_design')) {
        return p.plus_badge_design === null ? null : resolvePlusBadgeId(p.plus_badge_design);
      }
      return null;
    })(),
    plusBadge: (() => {
      if (uid.startsWith('guest_') || botMatch) return null;
      const isActivePlus = unifiedPlan.state === 'active' && Boolean(unifiedPlan.isPlus);
      if (!isActivePlus) return null;

      // Read strictly from PLUS fields (plus legacy "plus:<N>" fallback if not yet migrated)
      const isPlusVisible =
        typeof u.plus_badge_visible === 'boolean'
          ? u.plus_badge_visible
          : typeof p.plus_badge_visible === 'boolean'
          ? p.plus_badge_visible
          : true;
      if (!isPlusVisible) return null;

      let candidateRaw: unknown = undefined;
      if (Object.prototype.hasOwnProperty.call(p, 'd1PlusBadge') && p.d1PlusBadge !== undefined && p.d1PlusBadge !== null) {
        candidateRaw = p.d1PlusBadge;
      } else if (Object.prototype.hasOwnProperty.call(u, 'plus_badge_id') && u.plus_badge_id !== undefined && u.plus_badge_id !== null) {
        candidateRaw = u.plus_badge_id;
      } else if (Object.prototype.hasOwnProperty.call(u, 'plus_badge_design') && u.plus_badge_design !== undefined && u.plus_badge_design !== null) {
        candidateRaw = u.plus_badge_design;
      } else if (Object.prototype.hasOwnProperty.call(p, 'plus_badge_id') && p.plus_badge_id !== undefined && p.plus_badge_id !== null) {
        candidateRaw = p.plus_badge_id;
      } else if (Object.prototype.hasOwnProperty.call(p, 'plus_badge_design') && p.plus_badge_design !== undefined && p.plus_badge_design !== null) {
        candidateRaw = p.plus_badge_design;
      } else if (Object.prototype.hasOwnProperty.call(p, 'plusBadge') && p.plusBadge !== undefined && p.plusBadge !== null) {
        candidateRaw = p.plusBadge;
      } else if (typeof u.proBadgeDesign === 'string' && u.proBadgeDesign.trim().toLowerCase().startsWith('plus:')) {
        candidateRaw = u.proBadgeDesign;
      } else if (typeof p.proBadge === 'string' && p.proBadge.trim().toLowerCase().startsWith('plus:')) {
        candidateRaw = p.proBadge;
      }

      return resolveSafePlusBadgeId(candidateRaw, {
        entitled: isActivePlus,
        visible: isPlusVisible,
        fallbackToDefault: true,
      });
    })(),
    proBadge: (() => {
      if (uid.startsWith('guest_') || botMatch) return null;
      const isPlusMember = unifiedPlan.planTier === 'plus' || Boolean(unifiedPlan.isPlus);
      const isActivePro =
        (unifiedPlan.state === 'active' || Boolean(unifiedPlan.isPro)) && !isPlusMember;
      if (!isActivePro) return null;

      const isVisible =
        u.proBadgeVisible !== undefined
          ? Boolean(u.proBadgeVisible)
          : p.proBadgeVisible !== undefined
          ? Boolean(p.proBadgeVisible)
          : true;
      if (!isVisible) return null;

      const candidateDesign = p.proBadge || u.proBadgeDesign || p.proBadgeDesign || u.proBadge;
      const baseDesign = isValidProBadgeDesign(candidateDesign)
        ? normalizeProBadgeDesign(candidateDesign)
        : DEFAULT_PRO_BADGE_DESIGN;
      return baseDesign;
    })(),
    updatedAt: u.updatedAt || p.updatedAt || null,
  };
}

async function fetchD1ProfilesBatch(uids: string[]): Promise<Record<string, Record<string, any>>> {
  if (!uids || uids.length === 0) return {};
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => {
    controller?.abort();
  }, 8000);
  try {
    const clean = Array.from(new Set(uids.map((u) => String(u || '').trim()).filter(Boolean))).slice(
      0,
      100
    );
    if (clean.length === 0) return {};
    const res = await fetch(
      `/api/auth/resolve-profiles?uids=${encodeURIComponent(clean.join(','))}`,
      {
        headers: { Accept: 'application/json' },
        signal: controller?.signal,
      }
    );
    if (!res.ok) return {};
    const data = await res.json();
    if (data && data.ok && data.profiles && typeof data.profiles === 'object') {
      return data.profiles as Record<string, Record<string, any>>;
    }
  } catch {
    // Non-fatal
  } finally {
    clearTimeout(timer);
  }
  return {};
}

async function fetchPublicProfileFromNetwork(uid: string): Promise<PublicProfile | null> {
  try {
    const [pubSnap, userSnap, walletSnap, d1Map] = await Promise.all([
      getDoc(doc(db, 'publicProfiles', uid)).catch(() => null),
      getDoc(doc(db, 'users', uid)).catch(() => null),
      getDoc(doc(db, 'wallets', uid)).catch(() => null),
      fetchD1ProfilesBatch([uid]),
    ]);

    const pubData = pubSnap?.exists() ? pubSnap.data() : null;
    const uData = userSnap?.exists() ? userSnap.data() : null;
    const walletData = walletSnap?.exists() ? walletSnap.data() : null;
    const d1Data = d1Map[uid] || null;

    const botMatch = BOARDLY_BOT_ACCOUNTS.find((b) => b.uid === uid);
    const isSuperAdmin = isAdminAccount(uid);

    if (!pubData && !uData && !walletData && !d1Data && !botMatch && !isSuperAdmin) {
      return null;
    }

    const d1CleanDisplayName = (() => {
      const dn = String(d1Data?.display_name || d1Data?.displayName || '').trim();
      const un = getRawUsername({ username: d1Data?.username }).toLowerCase();
      if (!dn) return '';
      if (un && dn.toLowerCase() === un) return '';
      return dn;
    })();

    const d1PlanFields = d1Data
      ? {
          ...(d1Data.plan !== undefined && d1Data.plan !== null ? { plan: d1Data.plan } : {}),
          ...(d1Data.planTier !== undefined && d1Data.planTier !== null
            ? { planTier: d1Data.planTier }
            : {}),
          ...(typeof d1Data.isPro === 'boolean' ? { isPro: d1Data.isPro } : {}),
          ...(typeof d1Data.isPlus === 'boolean' ? { isPlus: d1Data.isPlus } : {}),
          ...(typeof d1Data.isMax === 'boolean' ? { isMax: d1Data.isMax } : {}),
          ...(typeof d1Data.isPremium === 'boolean' ? { isPremium: d1Data.isPremium } : {}),
          ...(d1Data.proPlanId !== undefined ? { proPlanId: d1Data.proPlanId } : {}),
          ...(d1Data.plusPlanId !== undefined ? { plusPlanId: d1Data.plusPlanId } : {}),
          ...(d1Data.maxPlanId !== undefined ? { maxPlanId: d1Data.maxPlanId } : {}),
          ...(d1Data.planId !== undefined ? { planId: d1Data.planId } : {}),
          ...(d1Data.proUntil !== undefined ? { proUntil: d1Data.proUntil } : {}),
          ...(d1Data.plusUntil !== undefined ? { plusUntil: d1Data.plusUntil } : {}),
          ...(d1Data.maxUntil !== undefined ? { maxUntil: d1Data.maxUntil } : {}),
          ...(d1Data.planExpiresAt !== undefined ? { planExpiresAt: d1Data.planExpiresAt } : {}),
          ...(d1Data.premiumExpiresAt !== undefined
            ? { premiumExpiresAt: d1Data.premiumExpiresAt }
            : {}),
          ...(d1Data.premiumSource !== undefined ? { premiumSource: d1Data.premiumSource } : {}),
          ...(typeof d1Data.isExaminer === 'boolean' ? { isExaminer: d1Data.isExaminer } : {}),
          ...(typeof d1Data.isCaptain === 'boolean' ? { isCaptain: d1Data.isCaptain } : {}),
          ...(d1Data.captainStatus !== undefined ? { captainStatus: d1Data.captainStatus } : {}),
          ...(typeof d1Data.isAdmin === 'boolean' ? { isAdmin: d1Data.isAdmin } : {}),
          ...(typeof d1Data.isSuperAdmin === 'boolean'
            ? { isSuperAdmin: d1Data.isSuperAdmin }
            : {}),
        }
      : {};

    const d1AvatarUrl = d1Data
      ? sanitizeCustomMediaUrl(
          d1Data.customAvatarUrl ??
            d1Data.avatarUrl ??
            d1Data.avatar_url ??
            d1Data.photoURL ??
            d1Data.avatar
        )
      : null;
    const d1CosmeticAvatar = d1Data
      ? resolveCosmeticItemId(d1Data.equippedAvatar ?? d1Data.avatar, 'avatar')
      : null;

    const mergedPub = {
      ...(pubData || {}),
      ...d1PlanFields,
      ...(d1Data
        ? {
            ...(d1Data.username ? { username: d1Data.username } : {}),
            ...(d1CleanDisplayName
              ? { displayName: d1CleanDisplayName, display_name: d1CleanDisplayName }
              : {}),
            ...(d1CosmeticAvatar
              ? { avatar: d1CosmeticAvatar, equippedAvatar: d1CosmeticAvatar }
              : {}),
            ...(d1AvatarUrl
              ? {
                  customAvatarUrl: d1AvatarUrl,
                  avatarUrl: d1AvatarUrl,
                  avatar_url: d1AvatarUrl,
                  photoURL: d1AvatarUrl,
                }
              : {}),
            ...(d1Data.frame ? { frame: d1Data.frame, equippedFrame: d1Data.frame } : {}),
            ...(d1Data.role ? { d1Role: d1Data.role } : {}),
            ...(d1Data.customRole ? { customRole: d1Data.customRole, d1CustomRole: d1Data.customRole } : {}),
            ...(d1Data.bio !== null && d1Data.bio !== undefined ? { bio: d1Data.bio } : {}),
            ...(d1Data.status !== null && d1Data.status !== undefined ? { status: d1Data.status } : {}),
            ...(d1Data.accent ? { accent: d1Data.accent } : {}),
            ...(d1Data.proBadge !== undefined ? { proBadge: d1Data.proBadge } : {}),
            ...(d1Data.plusBadge !== undefined
              ? { plusBadge: d1Data.plusBadge, d1PlusBadge: d1Data.plusBadge }
              : {}),
            ...(d1Data.plus_badge_design !== undefined
              ? { plus_badge_design: d1Data.plus_badge_design }
              : {}),
            ...(typeof d1Data.plus_badge_visible === 'boolean'
              ? { plus_badge_visible: d1Data.plus_badge_visible }
              : {}),
          }
        : {}),
    };
    const mergedUser = {
      ...(uData || {}),
      ...(d1Data
        ? {
            ...(d1Data.username ? { username: d1Data.username } : {}),
            ...(!uData?.displayName && !uData?.display_name && d1CleanDisplayName
              ? { displayName: d1CleanDisplayName, display_name: d1CleanDisplayName }
              : {}),
            ...(d1CosmeticAvatar
              ? { avatar: d1CosmeticAvatar, equippedAvatar: d1CosmeticAvatar }
              : {}),
            ...(d1AvatarUrl
              ? {
                  customAvatarUrl: d1AvatarUrl,
                  avatarUrl: d1AvatarUrl,
                  avatar_url: d1AvatarUrl,
                  photoURL: d1AvatarUrl,
                }
              : {}),
            ...(d1Data.frame ? { frame: d1Data.frame, equippedFrame: d1Data.frame } : {}),
          }
        : {}),
    };

    const profile = normalizePublicProfileDoc(uid, mergedPub, mergedUser, walletData);
    saveToCaches(uid, profile);
    return profile;
  } catch (err) {
    console.warn(`[publicProfileService] Failed to fetch profile for ${uid}:`, err);
    return null;
  }
}

export async function getPublicProfile(
  uid: string,
  options?: { forceRefresh?: boolean }
): Promise<PublicProfile | null> {
  if (!uid) return null;

  if (!options?.forceRefresh) {
    const cached = getCachedPublicProfile(uid);
    if (cached) {
      return cached;
    }

    const existingPromise = inFlightRequests.get(uid);
    if (existingPromise) {
      return existingPromise;
    }
  } else {
    invalidatePublicProfileCache(uid);
  }

  const promise = fetchPublicProfileFromNetwork(uid).finally(() => {
    inFlightRequests.delete(uid);
  });

  inFlightRequests.set(uid, promise);
  return promise;
}

/**
 * Resolves a profile by username or UID, including 14-day held old usernames from D1 `username_history`.
 */
export async function resolveProfileByUsernameOrUid(rawParam: string): Promise<{
  profile: PublicProfile | null;
  redirectedFromOldUsername?: boolean;
  currentUsername?: string | null;
}> {
  const clean = String(rawParam || '').trim().replace(/^@/, '');
  if (!clean) return { profile: null };

  // Check D1 username/history endpoint first (single hop)
  try {
    const res = await fetch(
      `/api/auth/resolve-profiles?username=${encodeURIComponent(clean)}`,
      { headers: { Accept: 'application/json' } }
    );
    if (res.ok) {
      const data = await res.json();
      if (data?.ok && data?.profile?.uid) {
        const resolvedUid = String(data.profile.uid);
        const fullProfile = await getPublicProfile(resolvedUid, { forceRefresh: true });
        if (fullProfile) {
          return {
            profile: fullProfile,
            redirectedFromOldUsername: Boolean(data.redirectedFromOldUsername),
            currentUsername:
              data.currentUsername || fullProfile.username || data.profile.username || null,
          };
        }
        const d1Payload = {
          ...data.profile,
          d1Role: data.profile.role,
          d1CustomRole: data.profile.customRole,
        };
        const fallbackProfile = normalizePublicProfileDoc(resolvedUid, d1Payload, d1Payload, null);
        saveToCaches(resolvedUid, fallbackProfile);
        return {
          profile: fallbackProfile,
          redirectedFromOldUsername: Boolean(data.redirectedFromOldUsername),
          currentUsername: data.currentUsername || fallbackProfile.username || null,
        };
      }
    }
  } catch {
    // Fall through to Firestore resolution
  }

  const directByUid = await getPublicProfile(clean, { forceRefresh: true });
  if (directByUid) {
    return { profile: directByUid };
  }

  return { profile: null };
}

/**
 * Batch fetches multiple public profiles in ONE batched lookup per page of results.
 */
export async function getPublicProfiles(uids: string[]): Promise<Map<string, PublicProfile>> {
  const result = new Map<string, PublicProfile>();
  if (!uids || uids.length === 0) return result;

  const uniqueUids = Array.from(new Set(uids.filter(Boolean)));
  const missingUids: string[] = [];

  for (const uid of uniqueUids) {
    const cached = getCachedPublicProfile(uid);
    if (cached) {
      result.set(uid, cached);
      continue;
    }
    missingUids.push(uid);
  }

  if (missingUids.length === 0) {
    return result;
  }

  // 1. Run D1 batch lookup in parallel with chunked Firestore `in` queries on publicProfiles + users
  const CHUNK_SIZE = 10;
  const chunks: string[][] = [];
  for (let i = 0; i < missingUids.length; i += CHUNK_SIZE) {
    chunks.push(missingUids.slice(i, i + CHUNK_SIZE));
  }

  const [d1ProfilesByUid, chunkSnapshots] = await Promise.all([
    fetchD1ProfilesBatch(missingUids),
    Promise.all(
      chunks.map(async (chunk) => {
        try {
          const [pubSnap, userSnap] = await Promise.all([
            getDocs(query(collection(db, 'publicProfiles'), where(documentId(), 'in', chunk))).catch(
              () => null
            ),
            getDocs(query(collection(db, 'users'), where(documentId(), 'in', chunk))).catch(
              () => null
            ),
          ]);
          return { chunk, pubSnap, userSnap };
        } catch (err) {
          console.warn('[publicProfileService] Batch fetch chunk error:', err);
          return { chunk, pubSnap: null, userSnap: null };
        }
      })
    ),
  ]);

  for (const { chunk, pubSnap, userSnap } of chunkSnapshots) {
    const pubDocsByUid = new Map<string, Record<string, any>>();
    pubSnap?.docs.forEach((docSnap) => {
      pubDocsByUid.set(docSnap.id, docSnap.data());
    });
    const userDocsByUid = new Map<string, Record<string, any>>();
    userSnap?.docs.forEach((docSnap) => {
      userDocsByUid.set(docSnap.id, docSnap.data());
    });

    for (const uid of chunk) {
      const pubData = pubDocsByUid.get(uid) || null;
      const uData = userDocsByUid.get(uid) || null;
      const d1Data = d1ProfilesByUid[uid] || null;
      const botMatch = BOARDLY_BOT_ACCOUNTS.find((b) => b.uid === uid);
      const isSuperAdmin = isAdminAccount(uid);

      if (pubData || uData || d1Data || botMatch || isSuperAdmin) {
        const d1CleanName = (() => {
          const dn = String(d1Data?.display_name || d1Data?.displayName || '').trim();
          const un = getRawUsername({ username: d1Data?.username }).toLowerCase();
          if (!dn) return '';
          if (un && dn.toLowerCase() === un) return '';
          return dn;
        })();
        const d1AvatarUrl = d1Data
          ? sanitizeCustomMediaUrl(
              d1Data.customAvatarUrl ??
                d1Data.avatarUrl ??
                d1Data.avatar_url ??
                d1Data.photoURL ??
                d1Data.avatar
            )
          : null;
        const d1CosmeticAvatar = d1Data
          ? resolveCosmeticItemId(d1Data.equippedAvatar ?? d1Data.avatar, 'avatar')
          : null;
        const d1BatchPlanFields = d1Data
          ? {
              ...(d1Data.plan !== undefined && d1Data.plan !== null ? { plan: d1Data.plan } : {}),
              ...(d1Data.planTier !== undefined && d1Data.planTier !== null
                ? { planTier: d1Data.planTier }
                : {}),
              ...(typeof d1Data.isPro === 'boolean' ? { isPro: d1Data.isPro } : {}),
              ...(typeof d1Data.isPlus === 'boolean' ? { isPlus: d1Data.isPlus } : {}),
              ...(typeof d1Data.isMax === 'boolean' ? { isMax: d1Data.isMax } : {}),
              ...(typeof d1Data.isPremium === 'boolean' ? { isPremium: d1Data.isPremium } : {}),
              ...(d1Data.proPlanId !== undefined ? { proPlanId: d1Data.proPlanId } : {}),
              ...(d1Data.plusPlanId !== undefined ? { plusPlanId: d1Data.plusPlanId } : {}),
              ...(d1Data.maxPlanId !== undefined ? { maxPlanId: d1Data.maxPlanId } : {}),
              ...(d1Data.planId !== undefined ? { planId: d1Data.planId } : {}),
              ...(d1Data.proUntil !== undefined ? { proUntil: d1Data.proUntil } : {}),
              ...(d1Data.plusUntil !== undefined ? { plusUntil: d1Data.plusUntil } : {}),
              ...(d1Data.maxUntil !== undefined ? { maxUntil: d1Data.maxUntil } : {}),
              ...(d1Data.planExpiresAt !== undefined
                ? { planExpiresAt: d1Data.planExpiresAt }
                : {}),
              ...(d1Data.premiumExpiresAt !== undefined
                ? { premiumExpiresAt: d1Data.premiumExpiresAt }
                : {}),
              ...(d1Data.premiumSource !== undefined
                ? { premiumSource: d1Data.premiumSource }
                : {}),
              ...(typeof d1Data.isExaminer === 'boolean'
                ? { isExaminer: d1Data.isExaminer }
                : {}),
              ...(typeof d1Data.isCaptain === 'boolean' ? { isCaptain: d1Data.isCaptain } : {}),
              ...(d1Data.captainStatus !== undefined
                ? { captainStatus: d1Data.captainStatus }
                : {}),
              ...(typeof d1Data.isAdmin === 'boolean' ? { isAdmin: d1Data.isAdmin } : {}),
              ...(typeof d1Data.isSuperAdmin === 'boolean'
                ? { isSuperAdmin: d1Data.isSuperAdmin }
                : {}),
            }
          : {};
        const mergedPub = {
          ...(pubData || {}),
          ...d1BatchPlanFields,
          ...(d1Data
            ? {
                ...(d1Data.username ? { username: d1Data.username } : {}),
                ...(d1CleanName ? { displayName: d1CleanName, display_name: d1CleanName } : {}),
                ...(d1CosmeticAvatar
                  ? { avatar: d1CosmeticAvatar, equippedAvatar: d1CosmeticAvatar }
                  : {}),
                ...(d1AvatarUrl
                  ? {
                      customAvatarUrl: d1AvatarUrl,
                      avatarUrl: d1AvatarUrl,
                      avatar_url: d1AvatarUrl,
                      photoURL: d1AvatarUrl,
                    }
                  : {}),
                ...(d1Data.frame ? { frame: d1Data.frame, equippedFrame: d1Data.frame } : {}),
                ...(d1Data.role ? { d1Role: d1Data.role } : {}),
                ...(d1Data.customRole
                  ? { customRole: d1Data.customRole, d1CustomRole: d1Data.customRole }
                  : {}),
                ...(d1Data.proBadge !== undefined ? { proBadge: d1Data.proBadge } : {}),
                ...(d1Data.plusBadge !== undefined
                  ? { plusBadge: d1Data.plusBadge, d1PlusBadge: d1Data.plusBadge }
                  : {}),
                ...(d1Data.plus_badge_design !== undefined
                  ? { plus_badge_design: d1Data.plus_badge_design }
                  : {}),
                ...(typeof d1Data.plus_badge_visible === 'boolean'
                  ? { plus_badge_visible: d1Data.plus_badge_visible }
                  : {}),
              }
            : {}),
        };
        const mergedUser = {
          ...(uData || {}),
          ...(d1Data
            ? {
                ...(d1Data.username ? { username: d1Data.username } : {}),
                ...(!uData?.displayName && !uData?.display_name && d1CleanName
                  ? { displayName: d1CleanName, display_name: d1CleanName }
                  : {}),
                ...(d1CosmeticAvatar
                  ? { avatar: d1CosmeticAvatar, equippedAvatar: d1CosmeticAvatar }
                  : {}),
                ...(d1AvatarUrl
                  ? {
                      customAvatarUrl: d1AvatarUrl,
                      avatarUrl: d1AvatarUrl,
                      avatar_url: d1AvatarUrl,
                      photoURL: d1AvatarUrl,
                    }
                  : {}),
                ...(d1Data.frame ? { frame: d1Data.frame, equippedFrame: d1Data.frame } : {}),
              }
            : {}),
        };
        const prof = normalizePublicProfileDoc(uid, mergedPub, mergedUser, null);
        saveToCaches(uid, prof);
        result.set(uid, prof);
      }
    }
  }

  return result;
}

// Microtask batch coalescer for component-level live badge/profile requests (zero N+1 queries)
const pendingBatchQueue = new Map<string, Array<(profile: PublicProfile | null) => void>>();
let pendingBatchTimer: ReturnType<typeof setTimeout> | null = null;

function flushPendingProfileBatch(): void {
  pendingBatchTimer = null;
  if (pendingBatchQueue.size === 0) return;

  const entries = Array.from(pendingBatchQueue.entries());
  pendingBatchQueue.clear();
  const uids = entries.map(([u]) => u);

  void getPublicProfiles(uids)
    .then((map) => {
      for (const [uid, resolvers] of entries) {
        const prof = map.get(uid) ?? null;
        for (const resolve of resolvers) {
          resolve(prof);
        }
      }
    })
    .catch(() => {
      for (const [, resolvers] of entries) {
        for (const resolve of resolvers) {
          resolve(null);
        }
      }
    });
}

/**
 * Coalesces concurrent profile lookups from mounted cards/comments/rows within a 12ms window
 * into ONE batched `getPublicProfiles` call.
 */
export function requestPublicProfile(uid: string): Promise<PublicProfile | null> {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid || cleanUid === 'anonymous' || cleanUid.startsWith('guest_')) {
    return Promise.resolve(null);
  }
  const cached = getCachedPublicProfile(cleanUid);
  if (cached) {
    return Promise.resolve(cached);
  }
  const inFlight = inFlightRequests.get(cleanUid);
  if (inFlight) {
    return inFlight;
  }

  return new Promise<PublicProfile | null>((resolve) => {
    const existing = pendingBatchQueue.get(cleanUid);
    if (existing) {
      existing.push(resolve);
    } else {
      pendingBatchQueue.set(cleanUid, [resolve]);
    }
    if (!pendingBatchTimer) {
      pendingBatchTimer = setTimeout(flushPendingProfileBatch, 12);
    }
  });
}

const nameToUidCache = new Map<string, string | null>();

export function getCachedUidByName(name?: string | null): string | null {
  if (!name) return null;
  const key = name.trim().toLowerCase();
  if (!key) return null;
  return nameToUidCache.get(key) ?? null;
}

/**
 * Resolves a public profile strictly for known system bot accounts if needed.
 * Never resolves user identity or role from display_name or username_lower.
 */
export async function resolvePublicProfileByName(
  rawName?: string | null
): Promise<PublicProfile | null> {
  if (!rawName) return null;
  const trimmed = rawName.trim();
  const key = trimmed.toLowerCase();
  if (!key || key === 'student' || key === 'a student' || key === 'anonymous') {
    return null;
  }

  const bot = BOARDLY_BOT_ACCOUNTS.find(
    (b) => b.displayName.toLowerCase() === key || (b.username && b.username.toLowerCase() === key)
  );
  if (bot) {
    nameToUidCache.set(key, bot.uid);
    return getPublicProfile(bot.uid);
  }

  return null;
}

/**
 * Syncs a user's private profile fields and equipped cosmetics to `publicProfiles/{uid}`.
 */
export async function syncUserPublicProfile(
  uid: string,
  data?: Record<string, any>
): Promise<void> {
  if (!uid) return;
  const input = data || {};

  try {
    const pubRef = doc(db, 'publicProfiles', uid);
    const existingSnap = await getDoc(pubRef).catch(() => null);
    const existingData = existingSnap?.exists() ? existingSnap.data() : {};

    const cleanUsername = input.username ? String(input.username).trim() : existingData.username;
    const cleanUsernameLower = cleanUsername ? cleanUsername.toLowerCase() : undefined;

    const rawEquippedAvatar =
      input.equipped?.avatar ??
      input.equippedAvatar ??
      input.avatar ??
      existingData.equippedAvatar ??
      existingData.avatar ??
      null;
    const equippedAvatar = resolveCosmeticItemId(rawEquippedAvatar, 'avatar');
    const rawEquippedFrame =
      input.equipped?.frame ??
      input.equippedFrame ??
      input.frame ??
      existingData.equippedFrame ??
      existingData.frame ??
      null;
    const equippedFrame = resolveCosmeticItemId(rawEquippedFrame, 'frame');
    const equippedNameplate =
      input.equipped?.nameplate ??
      input.equippedNameplate ??
      input.nameplate ??
      existingData.equippedNameplate ??
      existingData.nameplate ??
      null;
    const equippedBanner =
      input.equipped?.banner ??
      input.equippedBanner ??
      input.banner ??
      existingData.equippedBanner ??
      existingData.banner ??
      null;
    const equippedEffect =
      input.equipped?.effect ??
      input.equippedEffect ??
      input.effectId ??
      existingData.equippedEffect ??
      existingData.effectId ??
      null;

    const shortId =
      input.studentId ||
      input.shortId ||
      existingData.studentId ||
      existingData.shortId ||
      uid.slice(0, 6).toUpperCase();

    const cleanDisplayName = String(
      input.display_name ||
        input.displayName ||
        existingData.display_name ||
        existingData.displayName ||
        ''
    ).trim();

    const explicitPhotoProvided =
      'photoURL' in input || 'avatarUrl' in input || 'customAvatarUrl' in input;
    const explicitBannerProvided =
      'bannerUrl' in input ||
      'customBannerUrl' in input ||
      'equippedBanner' in input ||
      'banner' in input;
    const sanitizedPhotoUrl = explicitPhotoProvided
      ? sanitizeCustomMediaUrl(input.customAvatarUrl ?? input.avatarUrl ?? input.photoURL)
      : sanitizeCustomMediaUrl(
          existingData.customAvatarUrl ?? existingData.avatarUrl ?? existingData.photoURL
        );
    const sanitizedBannerUrl = explicitBannerProvided
      ? sanitizeCustomMediaUrl(
          input.customBannerUrl ?? input.bannerUrl ?? input.equippedBanner ?? input.banner
        )
      : sanitizeCustomMediaUrl(
          existingData.customBannerUrl ??
            existingData.bannerUrl ??
            existingData.equippedBanner ??
            existingData.banner
        );

    const payload: Record<string, any> = {
      uid,
      displayName: cleanDisplayName || sanitizeStudentDisplayName(existingData.name || 'Student', shortId),
      display_name: cleanDisplayName || undefined,
      studentId: shortId,
      shortId,
      board: input.board ?? existingData.board ?? null,
      grade: input.grade ?? input.class ?? existingData.grade ?? null,
      targetUniversity: input.targetUniversity ?? existingData.targetUniversity ?? null,
      bio: input.bio ?? existingData.bio ?? '',
      status: input.status ?? existingData.status ?? '',
      accent: input.accent ?? existingData.accent ?? '#D71921',
      avatar: equippedAvatar,
      avatarKey: input.avatarKey ?? existingData.avatarKey ?? null,
      avatarVariant: input.avatarVariant ?? existingData.avatarVariant ?? null,
      equippedAvatar,
      equippedFrame,
      equippedNameplate,
      equippedEffect,
      frame: equippedFrame,
      nameplate: equippedNameplate,
      effectId: equippedEffect,
      equipped: {
        avatar: equippedAvatar,
        frame: equippedFrame,
        nameplate: equippedNameplate,
        ...(explicitBannerProvided ? { banner: sanitizedBannerUrl } : {}),
        effect: equippedEffect,
      },
      ...(explicitPhotoProvided
        ? {
            photoURL: sanitizedPhotoUrl,
            avatarUrl: sanitizedPhotoUrl,
            customAvatarUrl: sanitizedPhotoUrl,
          }
        : {}),
      ...(explicitBannerProvided
        ? {
            bannerUrl: sanitizedBannerUrl,
            customBannerUrl: sanitizedBannerUrl,
            equippedBanner: sanitizedBannerUrl,
            banner: sanitizedBannerUrl,
          }
        : {}),
      equippedStreakBadges:
        input.equippedStreakBadges ?? existingData.equippedStreakBadges ?? [],
      updatedAt: serverTimestamp(),
    };

    if (cleanUsername) {
      payload.username = cleanUsername;
      payload.usernameLower = cleanUsernameLower;
    }

    if (!existingSnap?.exists()) {
      payload.role = input.role && ['student', 'Student'].includes(input.role) ? input.role : 'student';
      payload.isVerified = false;
      payload.followersCount = typeof input.followersCount === 'number' ? input.followersCount : 0;
      payload.followingCount = typeof input.followingCount === 'number' ? input.followingCount : 0;
      await setDoc(pubRef, payload);
    } else {
      await updateDoc(pubRef, payload);
    }

    if (cleanUsernameLower) {
      const oldUsernameLower = existingData.usernameLower;
      if (oldUsernameLower && oldUsernameLower !== cleanUsernameLower) {
        const oldRef = doc(db, 'usernames', oldUsernameLower);
        const oldSnap = await getDoc(oldRef).catch(() => null);
        if (oldSnap?.exists() && oldSnap.data()?.uid === uid) {
          await deleteDoc(oldRef).catch(() => {});
        }
      }
      const newUsernameRef = doc(db, 'usernames', cleanUsernameLower);
      await setDoc(
        newUsernameRef,
        {
          uid,
          username: cleanUsername,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    }

    invalidatePublicProfileCache(uid);
    broadcastPublicProfileUpdate(uid, {
      ...payload,
      updatedAt: new Date().toISOString(),
    });
    await syncProfileToD1Backend(uid, {
      ...input,
      displayName: payload.displayName,
      username: cleanUsername,
      avatar: equippedAvatar ?? sanitizedPhotoUrl,
      ...(sanitizedPhotoUrl
        ? {
            photoURL: sanitizedPhotoUrl,
            avatarUrl: sanitizedPhotoUrl,
            customAvatarUrl: sanitizedPhotoUrl,
          }
        : {}),
      frame: equippedFrame,
      bio: payload.bio,
      status: payload.status,
      accent: payload.accent,
    });
  } catch (err) {
    console.warn('[publicProfileService] syncUserPublicProfile notice:', err);
  }
}

export const syncPublicProfile = syncUserPublicProfile;
export type PublicUserProfileSummary = PublicProfile;

export async function backfillAllPublicProfiles(): Promise<{
  totalUsers: number;
  backfilled: number;
}> {
  const snap = await getDocs(query(collection(db, 'users'), limit(500)));
  let backfilled = 0;
  for (const d of snap.docs) {
    try {
      await syncUserPublicProfile(d.id, d.data());
      backfilled++;
    } catch {
      // Ignore individual user backfill error
    }
  }
  return { totalUsers: snap.docs.length, backfilled };
}

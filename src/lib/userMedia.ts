import { resolveUserBadgePlanTier, isAdminRoleValue } from './userBadges';
import { isGoogleAvatarUrl } from './userAvatarSerializer';
import { getDefaultAvatar, type MatrixAvatarVariant } from './matrixAvatarsData';
import type { PlanLikeUser, PlanTier } from './planTier';

export const USER_MEDIA_CACHE_KEY = 'boardly_user_media_cache_v1';
const LAST_KNOWN_UID_KEY = 'boardly_last_known_uid_v2';
const MEDIA_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/**
 * Canonical default avatar/banner markers.
 * Default PFP and default banner are rendered directly by <Avatar /> and <Banner />
 * without any external network dependency or Google photoURL fallback.
 */
export const DEFAULT_AVATAR_KIND = 'default' as const;
export const DEFAULT_BANNER_KIND = 'default' as const;

export interface UserMediaSubject extends PlanLikeUser {
  uid?: string | null;
  id?: string | null;
  displayName?: string | null;
  display_name?: string | null;
  name?: string | null;
  realName?: string | null;
  username?: string | null;
  email?: string | null;
  isGuest?: boolean | null;
  isAnonymous?: boolean | null;
  isAdmin?: boolean | null;
  isSuperAdmin?: boolean | null;
  customRole?: string | null;
  avatarUrl?: string | null;
  avatar_url?: string | null;
  customAvatarUrl?: string | null;
  photoURL?: string | null;
  avatar?: string | null;
  bannerUrl?: string | null;
  banner_url?: string | null;
  customBannerUrl?: string | null;
  banner?: string | null;
  equippedBanner?: string | null;
  equipped?: {
    avatar?: string | null;
    frame?: string | null;
    banner?: string | null;
    nameplate?: string | null;
    effect?: string | null;
  } | null;
}

export interface UserMediaOptions {
  /** Explicit authoritative plan tier override (e.g. from useEffectivePlan for signed-in user). */
  planTier?: PlanTier | string | null;
  /** Explicit authoritative admin/superadmin flag. */
  isAdmin?: boolean;
  /** Explicit guest flag (guests always receive default PFP & default banner). */
  isGuest?: boolean;
  /** Optional reference clock for expiry checks. */
  nowMs?: number;
}

export interface ResolvedAvatarMedia {
  kind: 'custom' | 'default';
  url: string | null;
  isCustom: boolean;
  canUseCustom: boolean;
  initials: string;
  matrixKey: string;
  matrixVariant: MatrixAvatarVariant;
}

export interface ResolvedBannerMedia {
  kind: 'custom' | 'default';
  url: string | null;
  isCustom: boolean;
  canUseCustom: boolean;
}

export interface CachedUserMediaState {
  uid: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  canUseCustom: boolean;
  updatedAt: number;
}

/**
 * Returns true if the URL points to a Google OAuth profile photo (must never be used as fallback).
 */
export function isGooglePhotoUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  return isGoogleAvatarUrl(url);
}

/**
 * Sanitizes a custom uploaded avatar or banner URL.
 * - Unconditionally rejects Google OAuth photoURLs (googleusercontent.com, ggpht.com, etc.).
 * - Rejects placeholder tokens ('none', 'custom', 'default', 'null', 'undefined').
 * - Allows only safe https/http URLs, same-origin /api/... or /... paths, or safe raster data:image/* URIs.
 */
export function sanitizeCustomMediaUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower === 'none' ||
    lower === 'custom' ||
    lower === 'default' ||
    lower === 'null' ||
    lower === 'undefined'
  ) {
    return null;
  }

  // Strictly block Google OAuth profile photos everywhere
  if (isGooglePhotoUrl(trimmed)) return null;

  // Reject dangerous schemes
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/') ||
    lower.startsWith('data:application/') ||
    lower.startsWith('data:image/svg')
  ) {
    return null;
  }

  // Allow safe raster data URIs (compressed WebP/JPEG/PNG/AVIF/GIF)
  if (lower.startsWith('data:image/')) {
    return /^data:image\/(png|jpeg|jpg|webp|avif|gif);base64,[a-z0-9+/=\s]+$/i.test(trimmed)
      ? trimmed
      : null;
  }

  // Normalize bare R2 object keys (e.g. `avatars/uid/pfp.webp` or `banners/uid/bg.webp`)
  if (/^(avatars|banners|posts|uploads)\/[^\s]+$/i.test(trimmed)) {
    return `/api/r2/${trimmed}`;
  }

  // Allow safe relative paths (e.g. /api/r2/avatars/..., /uploads/...)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  // Allow https:// and http:// URLs
  if (/^https?:\/\/[^\s]+$/i.test(trimmed)) {
    return trimmed;
  }

  return null;
}

const mediaCacheListeners = new Set<() => void>();

function notifyUserMediaCacheListeners(): void {
  for (const listener of mediaCacheListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

/**
 * Subscribes to same-tab updates of the signed-in user's media cache (upload, reset, plan downgrade, logout).
 */
export function subscribeUserMediaCache(listener: () => void): () => void {
  mediaCacheListeners.add(listener);
  return () => {
    mediaCacheListeners.delete(listener);
  };
}

/**
 * Extracts clean 1-character or 2-character display initial from any user/profile object (null-safe).
 */
export function getUserDisplayInitial(
  user?: UserMediaSubject | null,
  fallbackLabel?: string | null
): string {
  const candidates = [
    user?.displayName,
    user?.display_name,
    user?.name,
    user?.realName,
    user?.username,
    fallbackLabel,
    user?.email,
  ];
  for (const cand of candidates) {
    if (typeof cand !== 'string') continue;
    const cleaned = cand.replace(/^@+/, '').trim();
    if (cleaned && cleaned.toLowerCase() !== 'student') {
      return cleaned[0].toUpperCase();
    }
  }
  return 'B';
}

/**
 * Single source of truth for whether a user is entitled to custom PFP and custom banner.
 *
 * Rules:
 * - Free / Guest / Anonymous users: ALWAYS false (always default PFP and default banner).
 * - Active Pro, Plus, Max users (and Admins/SuperAdmins): true.
 * - Expired / downgraded Pro/Plus/Max users: automatically evaluates to false via resolveUserBadgePlanTier().
 */
export function canUseCustomMedia(
  user?: UserMediaSubject | null,
  options?: UserMediaOptions
): boolean {
  if (options?.isGuest) return false;
  if (user && typeof user === 'object') {
    if (user.isGuest === true || user.isAnonymous === true) return false;
    const rawUid = typeof user.uid === 'string' ? user.uid.trim() : '';
    if (rawUid === 'anonymous' || rawUid.startsWith('guest_')) return false;
  }

  if (options?.isAdmin === true) return true;
  if (user && typeof user === 'object') {
    if (user.isAdmin === true || user.isSuperAdmin === true) return true;
    if (isAdminRoleValue(user.role) || isAdminRoleValue(user.customRole)) return true;
  }

  const paidTier = resolveUserBadgePlanTier({
    planTier: options?.planTier,
    user: user && typeof user === 'object' ? user : null,
    isAdmin: options?.isAdmin,
    isGuest: options?.isGuest,
  }, options?.nowMs);

  return paidTier === 'pro' || paidTier === 'plus' || paidTier === 'max';
}

/**
 * Single source of truth for resolving a user's avatar across the entire app.
 * - Free or downgraded users ALWAYS receive { kind: 'default', url: null, isCustom: false }.
 * - Pro / Plus / Max (and Admin) users receive their custom uploaded avatar if set, otherwise default.
 * - Never returns a Google photoURL fallback.
 */
export function getAvatar(
  user?: UserMediaSubject | null,
  options?: UserMediaOptions
): ResolvedAvatarMedia {
  const safeUser = user && typeof user === 'object' ? user : null;
  const initials = getUserDisplayInitial(safeUser);
  const eligible = canUseCustomMedia(safeUser, options);
  const matrixSeed =
    (typeof safeUser?.uid === 'string' && safeUser.uid.trim()) ||
    (typeof safeUser?.id === 'string' && safeUser.id.trim()) ||
    (typeof safeUser?.username === 'string' && safeUser.username.trim()) ||
    (typeof safeUser?.displayName === 'string' && safeUser.displayName.trim()) ||
    '';
  const defaultMatrix = getDefaultAvatar(matrixSeed);

  if (!eligible || !safeUser) {
    return {
      kind: 'default',
      url: null,
      isCustom: false,
      canUseCustom: eligible,
      initials,
      matrixKey: defaultMatrix.key,
      matrixVariant: defaultMatrix.variant,
    };
  }

  const candidates: unknown[] = [
    safeUser.customAvatarUrl,
    safeUser.avatarUrl,
    safeUser.avatar_url,
    safeUser.photoURL,
    safeUser.avatar,
  ];

  for (const cand of candidates) {
    const safeUrl = sanitizeCustomMediaUrl(cand);
    if (safeUrl) {
      return {
        kind: 'custom',
        url: safeUrl,
        isCustom: true,
        canUseCustom: true,
        initials,
        matrixKey: defaultMatrix.key,
        matrixVariant: defaultMatrix.variant,
      };
    }
  }

  return {
    kind: 'default',
    url: null,
    isCustom: false,
    canUseCustom: true,
    initials,
    matrixKey: defaultMatrix.key,
    matrixVariant: defaultMatrix.variant,
  };
}

/**
 * Single source of truth for resolving a user's profile banner across the entire app.
 * - Free or downgraded users ALWAYS receive { kind: 'default', url: null, isCustom: false }.
 * - Pro / Plus / Max (and Admin) users receive their custom uploaded banner if set, otherwise default.
 */
export function getBanner(
  user?: UserMediaSubject | null,
  options?: UserMediaOptions
): ResolvedBannerMedia {
  const safeUser = user && typeof user === 'object' ? user : null;
  const eligible = canUseCustomMedia(safeUser, options);

  if (!eligible || !safeUser) {
    return {
      kind: 'default',
      url: null,
      isCustom: false,
      canUseCustom: eligible,
    };
  }

  const candidates: unknown[] = [
    safeUser.customBannerUrl,
    safeUser.bannerUrl,
    safeUser.banner_url,
    safeUser.equippedBanner,
    safeUser.banner,
    safeUser.equipped?.banner,
  ];

  for (const cand of candidates) {
    const safeUrl = sanitizeCustomMediaUrl(cand);
    if (safeUrl) {
      return {
        kind: 'custom',
        url: safeUrl,
        isCustom: true,
        canUseCustom: true,
      };
    }
  }

  return {
    kind: 'default',
    url: null,
    isCustom: false,
    canUseCustom: true,
  };
}

/**
 * Reads the signed-in user's last known avatar & banner state from localStorage.
 * - Returns null when missing, expired, malformed, or mismatched UID (so UI renders a neutral skeleton).
 * - Never returns Google photoURLs.
 */
export function readCachedUserMedia(expectedUid?: string | null): CachedUserMediaState | null {
  if (typeof window === 'undefined') return null;
  try {
    const cleanExpectedUid = typeof expectedUid === 'string' ? expectedUid.trim() : '';
    if (cleanExpectedUid.startsWith('guest_')) return null;

    if (!cleanExpectedUid) {
      const isAuthFlag = window.localStorage.getItem('boardly_user_authenticated') === 'true';
      if (!isAuthFlag) return null;
    }

    const raw = window.localStorage.getItem(USER_MEDIA_CACHE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Partial<CachedUserMediaState> | null;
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

    const updatedAt =
      typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
        ? parsed.updatedAt
        : 0;
    if (updatedAt > 0 && Date.now() - updatedAt > MEDIA_CACHE_TTL_MS) {
      window.localStorage.removeItem(USER_MEDIA_CACHE_KEY);
      return null;
    }

    const canUseCustom = parsed.canUseCustom === true;
    const avatarUrl = canUseCustom ? sanitizeCustomMediaUrl(parsed.avatarUrl) : null;
    const bannerUrl = canUseCustom ? sanitizeCustomMediaUrl(parsed.bannerUrl) : null;

    return {
      uid: cachedUid,
      avatarUrl,
      bannerUrl,
      canUseCustom,
      updatedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Persists the signed-in user's authoritative avatar & banner URLs to localStorage once Firestore arrives.
 * Automatically clears custom URLs to null if the user is Free or downgraded.
 */
export function writeCachedUserMedia(
  entry: Omit<CachedUserMediaState, 'updatedAt'>
): void {
  if (typeof window === 'undefined') return;
  const cleanUid = typeof entry?.uid === 'string' ? entry.uid.trim() : '';
  if (!cleanUid || cleanUid.startsWith('guest_')) return;

  try {
    const canUseCustom = entry.canUseCustom === true;
    const record: CachedUserMediaState = {
      uid: cleanUid,
      avatarUrl: canUseCustom ? sanitizeCustomMediaUrl(entry.avatarUrl) : null,
      bannerUrl: canUseCustom ? sanitizeCustomMediaUrl(entry.bannerUrl) : null,
      canUseCustom,
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(USER_MEDIA_CACHE_KEY, JSON.stringify(record));
    notifyUserMediaCacheListeners();
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/**
 * Clears cached user media (must be called on logout, account switch, and plan downgrade/change).
 */
export function clearCachedUserMedia(uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (uid && typeof uid === 'string' && uid.trim()) {
      const existing = readCachedUserMedia(uid.trim());
      if (!existing || existing.uid === uid.trim()) {
        window.localStorage.removeItem(USER_MEDIA_CACHE_KEY);
        notifyUserMediaCacheListeners();
      }
      return;
    }
    window.localStorage.removeItem(USER_MEDIA_CACHE_KEY);
    notifyUserMediaCacheListeners();
  } catch {
    // Ignore storage errors
  }
}

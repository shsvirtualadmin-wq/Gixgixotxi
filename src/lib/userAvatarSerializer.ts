import { isValidAvatar } from './matrixAvatarsData';

/**
 * Single Source of Truth for:
 *  1. Safe avatar URL normalization (`resolveSafeAvatarUrl`)
 *  2. Equipped Locker / free matrix avatar ID extraction (`resolveEquippedAvatarId`)
 *  3. Frame ID normalization (`normalizeFrameId`)
 *  4. Canonical Public User / Author Serialization (`serializePublicUserAuthor`)
 *
 * Pure TypeScript (safe in Browser, Express server, Cloudflare Workers, and Vitest).
 */

const PLACEHOLDER_STRINGS = new Set(['', 'none', 'null', 'undefined', 'custom', 'default']);

/**
 * Returns true if the URL points to a Google/Gmail OAuth profile photo.
 */
export function isGoogleAvatarUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const lower = raw.trim().toLowerCase();
  if (!lower) return false;
  return lower.includes('googleusercontent.com') || lower.includes('ggpht.com');
}

/**
 * Blocks Google/Gmail OAuth photo URLs and unsafe URI schemes so external account photos
 * or XSS vectors never leak as Boardly avatars.
 */
export function isBlockedAvatarUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const lower = raw.trim().toLowerCase();
  if (!lower) return false;
  if (
    isGoogleAvatarUrl(lower) ||
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:')
  ) {
    return true;
  }
  return false;
}

/**
 * Shared URL generator / normalizer for uploaded or external non-Google avatar images.
 * Accepts:
 *  - App-relative R2 / file / asset paths (`/api/r2/...`, `/api/posts/file?...`, `/assets/...`)
 *  - Bare R2 keys (`avatars/...`, `posts/...`) -> normalized to `/api/r2/...`
 *  - Valid `https://` or `http://` image URLs (excluding Google OAuth photo domains)
 *  - Base64 `data:image/(png|jpeg|jpg|webp|gif);base64,...` previews
 */
export function resolveSafeAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || PLACEHOLDER_STRINGS.has(trimmed.toLowerCase())) return null;
  if (isBlockedAvatarUrl(trimmed)) return null;

  const lower = trimmed.toLowerCase();

  // Store asset paths for catalog cosmetics belong to equippedAvatar, not uploaded avatar_url
  if (/^\/assets\/store\/(?:avatars\/|frames\/)?(?:pfp_|eclipse-wyrm)/i.test(trimmed)) {
    return null;
  }

  // Safe base64 image preview (e.g. optimistic upload before R2 round-trip)
  if (/^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }

  // App-relative safe paths
  if (
    trimmed.startsWith('/api/r2/') ||
    trimmed.startsWith('/api/avatars/') ||
    trimmed.startsWith('/api/posts/file') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/uploads/')
  ) {
    return trimmed;
  }

  // Bare R2 object key for uploaded user avatars (e.g. `avatars/uid/avatar.webp`)
  if (/^avatars\/[^\s?#]+$/i.test(trimmed)) {
    return `/api/r2/${trimmed}`;
  }

  // Valid http/https URLs (non-Google)
  if (lower.startsWith('https://') || lower.startsWith('http://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Extracts a canonical equipped Locker cosmetic avatar ID (`pfp_*`, `eclipse-wyrm`)
 * or a valid free system dot-matrix avatar key (`skull-01`, `robot-01`, etc.).
 */
export function resolveEquippedAvatarId(...candidates: unknown[]): string | null {
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || PLACEHOLDER_STRINGS.has(trimmed.toLowerCase())) continue;
    if (isBlockedAvatarUrl(trimmed)) continue;
    const lower = trimmed.toLowerCase();
    if (
      lower.startsWith('http://') ||
      lower.startsWith('https://') ||
      lower.startsWith('data:') ||
      lower.startsWith('blob:')
    ) {
      continue;
    }

    const storePathMatch = trimmed.match(/^\/assets\/store\/(?:avatars\/|frames\/)?([^/?#]+)/i);
    const candidate = (storePathMatch ? storePathMatch[1] : trimmed).trim();
    if (!candidate) continue;

    if (candidate === 'eclipse-wyrm' || candidate === 'pfp_eclipse_wyrm') {
      return 'eclipse-wyrm';
    }
    if (candidate.startsWith('pfp_')) {
      return candidate;
    }
    if (isValidAvatar(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Normalizes a cosmetic frame ID, repairing accidental whitespace (e.g. `"frame- emerald"` -> `"frame-emerald"`)
 * and extracting IDs from `/assets/store/frames/...` paths.
 */
export function normalizeFrameId(...candidates: unknown[]): string | null {
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || PLACEHOLDER_STRINGS.has(trimmed.toLowerCase())) continue;
    if (isBlockedAvatarUrl(trimmed)) continue;
    const lower = trimmed.toLowerCase();
    if (
      lower.startsWith('http://') ||
      lower.startsWith('https://') ||
      lower.startsWith('data:') ||
      lower.startsWith('blob:')
    ) {
      continue;
    }
    const storePathMatch = trimmed.match(/^\/assets\/store\/(?:frames\/)?([^/?#]+)/i);
    const candidate = (storePathMatch ? storePathMatch[1] : trimmed)
      .trim()
      .replace(/-\s+/g, '-')
      .replace(/\s+-/g, '-');
    if (candidate && !PLACEHOLDER_STRINGS.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return null;
}

/**
 * Resolves the highest-priority avatar value for storage/API payloads.
 * Order:
 *  1. Equipped Locker store cosmetic (`pfp_*`, `eclipse-wyrm`) or chosen free dot-matrix avatar key
 *  2. Safe uploaded `avatar_url` (non-Google)
 *  3. null
 */
export function resolveCanonicalAvatarValue(...candidates: unknown[]): string | null {
  const equipped = resolveEquippedAvatarId(...candidates);
  if (equipped) return equipped;
  for (const cand of candidates) {
    const safeUrl = resolveSafeAvatarUrl(cand);
    if (safeUrl) return safeUrl;
  }
  return null;
}

export interface RawAuthorInput {
  isAnonymous?: boolean;
  anonymousAlias?: string | null;
  uid?: string | null;
  displayName?: string | null;
  username?: string | null;
  equippedAvatar?: string | null;
  avatar?: string | null;
  avatarUrl?: string | null;
  avatar_url?: string | null;
  photoURL?: string | null;
  frame?: string | null;
  role?: string | null;
  customRole?: string | null;
  plusBadge?: number | null;
  proBadge?: string | null;
}

export interface SerializedPublicUser {
  uid: string | null;
  displayName: string;
  username: string | null;
  avatar: string | null;
  avatarUrl: string | null;
  avatar_url: string | null;
  equippedAvatar: string | null;
  frame: string | null;
  role: string;
  customRole: string | null;
  plusBadge: number | null;
  proBadge: string | null;
}

/**
 * ONE shared user serializer used across feed posts, comments, replies, notifications,
 * search, leaderboard, messages, and profile resolvers.
 */
export function serializePublicUserAuthor(input: RawAuthorInput): SerializedPublicUser {
  if (input.isAnonymous) {
    return {
      uid: null,
      displayName: String(input.anonymousAlias || 'Anonymous Student').trim() || 'Anonymous Student',
      username: null,
      avatar: null,
      avatarUrl: null,
      avatar_url: null,
      equippedAvatar: null,
      frame: null,
      role: 'student',
      customRole: null,
      plusBadge: null,
      proBadge: null,
    };
  }

  const uid = input.uid ? String(input.uid).trim() || null : null;
  const username = input.username ? String(input.username).trim() || null : null;
  const displayName =
    (input.displayName ? String(input.displayName).trim() : '') || username || 'Student';

  const equippedAvatar = resolveEquippedAvatarId(
    input.equippedAvatar,
    input.avatar,
    input.avatarUrl,
    input.avatar_url
  );

  const uploadedUrl =
    resolveSafeAvatarUrl(input.avatar_url) ||
    resolveSafeAvatarUrl(input.avatarUrl) ||
    resolveSafeAvatarUrl(input.avatar) ||
    resolveSafeAvatarUrl(input.photoURL) ||
    null;

  const effectiveAvatar = equippedAvatar || uploadedUrl || null;
  const frame = normalizeFrameId(input.frame);

  return {
    uid,
    displayName,
    username,
    avatar: effectiveAvatar,
    avatarUrl: uploadedUrl,
    avatar_url: uploadedUrl,
    equippedAvatar,
    frame,
    role: input.role ? String(input.role).trim() || 'student' : 'student',
    customRole: input.customRole ? String(input.customRole).trim() || null : null,
    plusBadge: typeof input.plusBadge === 'number' ? input.plusBadge : null,
    proBadge: typeof input.proBadge === 'string' && input.proBadge.trim() ? input.proBadge.trim() : null,
  };
}

/**
 * Expands a `SerializedPublicUser` into the canonical flat + nested fields returned
 * by Commons feed posts, comments, and replies APIs.
 */
export function serializeAuthorFieldsForContent(input: RawAuthorInput): Record<string, any> {
  const author = serializePublicUserAuthor(input);
  return {
    author,
    authorUid: author.uid,
    authorId: author.uid,
    authorName: author.displayName,
    authorUsername: author.username,
    authorAvatar: author.avatar,
    authorAvatarUrl: author.avatarUrl,
    avatar_url: author.avatar_url,
    authorEquippedAvatar: author.equippedAvatar,
    authorFrame: author.frame,
    authorPhotoURL: author.avatarUrl,
    authorRole: author.role,
    authorCustomRole: author.customRole,
    authorProBadge: author.proBadge,
    proBadge: author.proBadge,
    authorPlusBadge: author.plusBadge,
    plusBadge: author.plusBadge,
  };
}

import React, { useEffect, useState } from 'react';
import { getCosmeticById } from '@/data/cosmeticsCatalog';
import { AvatarFrame, AvatarPicture } from '@/components/koban/CosmeticRenderers';
import { MatrixAvatar } from '@/lib/matrixAvatars';
import { getDefaultAvatar, isValidAvatar, type MatrixAvatarVariant } from '@/lib/matrixAvatarsData';
import {
  isBlockedAvatarUrl,
  normalizeFrameId,
  resolveSafeAvatarUrl,
} from '@/lib/userAvatarSerializer';
import {
  getCachedPublicProfile,
  getPublicProfile,
  subscribePublicProfile,
  type PublicUserProfile,
} from '@/services/publicProfileService';

function isExternalOrDataUrl(val?: string | null): boolean {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim().toLowerCase();
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    isBlockedAvatarUrl(trimmed)
  );
}

function computeInitialHue(seed: string): number {
  let h = 0;
  for (const ch of String(seed || 'S')) {
    h = (h * 31 + ch.charCodeAt(0)) % 360;
  }
  return h;
}

function extractAvatarInitial(name?: string | null, fallbackInitials?: string | null): string {
  const raw = String(fallbackInitials || name || '').trim();
  if (!raw) return 'S';
  return raw[0].toUpperCase();
}

/**
 * Resolves a cosmetic or free system avatar ID from a raw value.
 * Handles direct catalog IDs (`pfp_pixel_pop_arcade`, `eclipse-wyrm`, `frame-topper-burst`),
 * legacy ID aliases (`pfp_eclipse_wyrm`), store asset paths (`/assets/store/pfp_.../poster.webp`),
 * whitespace-typo frame IDs (`frame- emerald`), and free system dot-matrix avatar keys (`skull-01`, `robot-01`, etc.)
 * when expectedSlot is 'avatar' or omitted.
 * Rejects Google/external photo URLs and unknown strings.
 */
export function resolveCosmeticItemId(
  val?: string | null,
  expectedSlot?: 'avatar' | 'frame'
): string | null {
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed === 'none' || trimmed === 'null' || trimmed === 'undefined') {
    return null;
  }
  if (isExternalOrDataUrl(trimmed)) {
    return null;
  }

  // Normalize accidental whitespace in frame IDs (e.g. "frame- emerald" -> "frame-emerald")
  const normalizedRaw = expectedSlot === 'frame' ? normalizeFrameId(trimmed) || trimmed : trimmed;

  // Extract cosmetic ID if a store asset path was saved instead of the ID
  const storePathMatch = normalizedRaw.match(
    /^\/assets\/store\/(?:avatars\/|frames\/)?([^/?#]+)/i
  );
  const candidate = storePathMatch ? storePathMatch[1] : normalizedRaw;

  const catalogItem = getCosmeticById(candidate);
  if (catalogItem) {
    if (!expectedSlot || catalogItem.type === expectedSlot) {
      return catalogItem.id;
    }
  }

  if ((!expectedSlot || expectedSlot === 'avatar') && isValidAvatar(candidate)) {
    return candidate;
  }

  return null;
}

export interface ResolvedUserAvatar {
  type: 'store' | 'matrix' | 'image' | 'initial';
  storeAvatarId: string | null;
  imageUrl: string | null;
  uid: string;
  matrixKey: string;
  matrixVariant: MatrixAvatarVariant;
  hasExplicitAvatar: boolean;
}

function resolveAvatarFromCandidates(
  cleanUid: string,
  orderedCandidates: Array<string | null | undefined>,
  fallbackMode: 'matrix' | 'initial' = 'matrix'
): ResolvedUserAvatar {
  const matrix = getDefaultAvatar(cleanUid);

  // 1. Equipped Locker store cosmetic avatar OR explicitly chosen free dot-matrix avatar key
  for (const cand of orderedCandidates) {
    const resolvedId = resolveCosmeticItemId(cand, 'avatar');
    if (resolvedId) {
      const catalogItem = getCosmeticById(resolvedId);
      if (catalogItem && catalogItem.type === 'avatar') {
        return {
          type: 'store',
          storeAvatarId: catalogItem.id,
          imageUrl: null,
          uid: cleanUid,
          matrixKey: matrix.key,
          matrixVariant: matrix.variant,
          hasExplicitAvatar: true,
        };
      }
      if (isValidAvatar(resolvedId)) {
        return {
          type: 'matrix',
          storeAvatarId: null,
          imageUrl: null,
          uid: cleanUid,
          matrixKey: resolvedId,
          matrixVariant: matrix.variant,
          hasExplicitAvatar: true,
        };
      }
    }
  }

  // 2. Uploaded avatar_url (safe R2 / non-Google image URL)
  for (const cand of orderedCandidates) {
    const safeUrl = resolveSafeAvatarUrl(cand);
    if (safeUrl) {
      return {
        type: 'image',
        storeAvatarId: null,
        imageUrl: safeUrl,
        uid: cleanUid,
        matrixKey: matrix.key,
        matrixVariant: matrix.variant,
        hasExplicitAvatar: true,
      };
    }
  }

  // 3. Fallback: initial letter (for UserAvatar / Commons / Sidebar) or deterministic matrix
  return {
    type: fallbackMode === 'initial' ? 'initial' : 'matrix',
    storeAvatarId: null,
    imageUrl: null,
    uid: cleanUid,
    matrixKey: matrix.key,
    matrixVariant: matrix.variant,
    hasExplicitAvatar: false,
  };
}

/**
 * Single shared avatar resolver for the entire app.
 * Resolution order:
 *  1. Equipped Locker avatar (store cosmetic or explicit free system dot-matrix avatar)
 *  2. Uploaded `avatar_url` (non-Google safe URL)
 *  3. Fallback (`initial` letter or deterministic `matrix` avatar)
 * Never exposes Google/Gmail OAuth photo URLs.
 */
export function resolveUserAvatar(
  uid?: string | null,
  ...avatarCandidates: Array<string | null | undefined>
): ResolvedUserAvatar {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  const cached = cleanUid && cleanUid !== 'anonymous' ? getCachedPublicProfile(cleanUid) : null;

  const orderedCandidates: Array<string | null | undefined> = [
    cached?.equipped?.avatar,
    cached?.equippedAvatar,
    ...avatarCandidates,
    cached?.avatar,
    cached?.avatarUrl,
    cached?.photoURL,
  ];

  return resolveAvatarFromCandidates(cleanUid, orderedCandidates, 'matrix');
}

export function resolveUserAvatarWithMode(
  uid: string | null | undefined,
  avatarCandidates: Array<string | null | undefined>,
  options?: { preferExplicitProps?: boolean; fallbackMode?: 'matrix' | 'initial' }
): ResolvedUserAvatar {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  const fallbackMode = options?.fallbackMode || 'initial';

  if (options?.preferExplicitProps) {
    return resolveAvatarFromCandidates(cleanUid, avatarCandidates, fallbackMode);
  }

  const cached = cleanUid && cleanUid !== 'anonymous' ? getCachedPublicProfile(cleanUid) : null;
  const orderedCandidates: Array<string | null | undefined> = [
    cached?.equipped?.avatar,
    cached?.equippedAvatar,
    ...avatarCandidates,
    cached?.avatar,
    cached?.avatarUrl,
    cached?.photoURL,
  ];

  return resolveAvatarFromCandidates(cleanUid, orderedCandidates, fallbackMode);
}

export interface BoardlyAvatarProps {
  uid?: string | null;
  equippedAvatar?: string | null;
  avatarUrl?: string | null;
  avatar_url?: string | null;
  photoURL?: string | null;
  avatar?: string | null;
  customAvatarUrl?: string | null;
  customPhotoURL?: string | null;
  alt?: string;
  frame?: string | null;
  name?: string | null;
  size?: number | 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  avatarKey?: string | null;
  avatarVariant?: string | null;
  forceStatic?: boolean;
  isSuperAdmin?: boolean;
  isAnonymous?: boolean;
  priority?: number;
  loading?: boolean;
  // Backward-compatible prop aliases
  avatarId?: string | null;
  equippedAvatarId?: string | null;
  frameId?: string | null;
  equippedFrameId?: string | null;
  fallbackInitials?: string | null;
  /** When true (e.g. Locker item tiles, sidebar/header with local loadout), explicit props override liveProfile */
  preferExplicitProps?: boolean;
  /** Fallback when user has neither equipped Locker avatar nor valid uploaded URL */
  fallbackMode?: 'matrix' | 'initial';
}

function normalizeAvatarSize(size?: number | 'xs' | 'sm' | 'md' | 'lg' | 'xl'): number {
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
    return size;
  }
  if (size === 'xs') return 28;
  if (size === 'sm') return 36;
  if (size === 'md') return 42;
  if (size === 'lg') return 52;
  if (size === 'xl') return 64;
  return 36;
}

/**
 * SHARED USER AVATAR COMPONENT (<BoardlyAvatar /> / <UserAvatar />)
 * Resolution order:
 *  1. Equipped Locker avatar (store cosmetic or explicit free matrix avatar)
 *  2. Uploaded `avatar_url` (with graceful image onError fallback)
 *  3. Initial-letter fallback (when `fallbackMode="initial"`) or deterministic matrix avatar
 * Wraps with equipped <AvatarFrame /> whenever present.
 */
export const BoardlyAvatar: React.FC<BoardlyAvatarProps> = React.memo(({
  uid,
  equippedAvatar,
  avatarUrl,
  avatar_url,
  photoURL,
  avatar,
  customAvatarUrl,
  customPhotoURL,
  alt,
  frame,
  name,
  size: rawSize = 36,
  className = '',
  avatarKey,
  avatarVariant,
  forceStatic = false,
  isAnonymous = false,
  priority,
  loading = false,
  avatarId,
  equippedAvatarId,
  frameId,
  equippedFrameId,
  fallbackInitials,
  preferExplicitProps = false,
  fallbackMode = 'matrix',
}) => {
  const cleanUid = !isAnonymous && typeof uid === 'string' ? uid.trim() : '';
  const canLookupLive = Boolean(!isAnonymous && !preferExplicitProps && cleanUid && cleanUid !== 'anonymous');

  const [liveProfile, setLiveProfile] = useState<PublicUserProfile | null>(() =>
    canLookupLive ? getCachedPublicProfile(cleanUid) : null
  );
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    if (!canLookupLive) {
      setLiveProfile(null);
      return;
    }
    const cached = getCachedPublicProfile(cleanUid);
    if (cached) {
      setLiveProfile(cached);
    } else {
      void getPublicProfile(cleanUid)
        .then((prof) => {
          if (prof) setLiveProfile(prof);
        })
        .catch(() => {});
    }

    return subscribePublicProfile(cleanUid, (updated) => {
      setLiveProfile(updated);
    });
  }, [cleanUid, canLookupLive]);

  const size = normalizeAvatarSize(rawSize);

  const hasExplicitLiveFrame = Boolean(
    !isAnonymous &&
      !preferExplicitProps &&
      liveProfile?.equipped &&
      Object.prototype.hasOwnProperty.call(liveProfile.equipped, 'frame')
  );
  const effectiveFrame = isAnonymous
    ? null
    : preferExplicitProps
    ? equippedFrameId ?? frameId ?? frame ?? null
    : hasExplicitLiveFrame
    ? liveProfile!.equipped!.frame ?? null
    : liveProfile?.equippedFrame ||
      liveProfile?.frame ||
      frame ||
      frameId ||
      equippedFrameId ||
      null;

  const candidates: Array<string | null | undefined> = isAnonymous
    ? []
    : preferExplicitProps
    ? [
        equippedAvatar,
        equippedAvatarId,
        avatarId,
        avatar,
        avatarKey,
        avatarUrl,
        avatar_url,
        customAvatarUrl,
        customPhotoURL,
        photoURL,
      ]
    : [
        liveProfile?.equipped?.avatar,
        liveProfile?.equippedAvatar,
        equippedAvatar,
        equippedAvatarId,
        liveProfile?.avatar,
        liveProfile?.avatarUrl,
        liveProfile?.photoURL,
        avatarId,
        avatar,
        avatarKey,
        avatarUrl,
        avatar_url,
        customAvatarUrl,
        customPhotoURL,
        photoURL,
      ];

  const resolved = isAnonymous
    ? {
        type: 'initial' as const,
        storeAvatarId: null,
        imageUrl: null,
        uid: '',
        matrixKey: getDefaultAvatar('').key,
        matrixVariant: getDefaultAvatar('').variant,
        hasExplicitAvatar: false,
      }
    : resolveUserAvatarWithMode(cleanUid, candidates, {
        preferExplicitProps,
        fallbackMode,
      });

  // Reset image error state whenever the target uploaded URL changes
  useEffect(() => {
    setImgFailed(false);
  }, [resolved.imageUrl]);

  const displayNameForInitial =
    name || liveProfile?.displayName || liveProfile?.username || '';
  const initialChar = isAnonymous
    ? '?'
    : extractAvatarInitial(displayNameForInitial, fallbackInitials);
  const initialHue = computeInitialHue(displayNameForInitial || cleanUid || 'S');
  const initialFontSize = Math.max(11, Math.round(size * 0.42));

  const renderInitialFallback = () => (
    <span
      className="w-full h-full rounded-full flex items-center justify-center font-bold select-none"
      style={
        isAnonymous
          ? {
              background: 'var(--cm-card, var(--surface, #1f1f23))',
              color: 'var(--cm-ink, var(--text, #e4e4e7))',
              border: '2px dashed var(--cm-ink, var(--text, #a1a1aa))',
              fontSize: initialFontSize,
              lineHeight: 1,
            }
          : {
              background: `linear-gradient(135deg, hsl(${initialHue} 72% 55%), hsl(${(initialHue + 45) % 360} 70% 38%))`,
              color: '#ffffff',
              fontSize: initialFontSize,
              lineHeight: 1,
            }
      }
      data-avatar-fallback="initial"
      aria-hidden="true"
    >
      {initialChar}
    </span>
  );

  const skeletonPlaceholder = (
    <div
      className="w-full h-full rounded-full animate-pulse select-none bg-black/10 dark:bg-white/10"
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
      }}
      aria-hidden="true"
    />
  );

  let innerAvatar: React.ReactNode;
  const isPriorityAvatar = Boolean((typeof priority === 'number' && priority >= 5) || preferExplicitProps);

  if (loading && !resolved.hasExplicitAvatar) {
    innerAvatar = skeletonPlaceholder;
  } else if (isAnonymous) {
    innerAvatar = renderInitialFallback();
  } else if (resolved.type === 'store' && resolved.storeAvatarId) {
    innerAvatar = (
      <AvatarPicture
        avatarId={resolved.storeAvatarId}
        uid={resolved.uid}
        seed={resolved.uid}
        size={size}
        forceStatic={forceStatic}
        priority={priority ?? (size >= 56 ? 10 : 1)}
        className="w-full h-full object-cover rounded-full"
      />
    );
  } else if (resolved.type === 'image' && resolved.imageUrl && !imgFailed) {
    innerAvatar = (
      <img
        src={resolved.imageUrl}
        alt={alt || (displayNameForInitial ? `${displayNameForInitial} avatar` : 'User avatar')}
        loading={isPriorityAvatar ? 'eager' : 'lazy'}
        decoding={isPriorityAvatar ? 'sync' : 'async'}
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover rounded-full select-none"
        data-avatar-source="uploaded-url"
      />
    );
  } else if (resolved.type === 'matrix' && (!imgFailed || fallbackMode === 'matrix')) {
    innerAvatar = (
      <MatrixAvatar
        uid={resolved.uid}
        seed={resolved.uid}
        avatarKey={resolved.matrixKey}
        variant={avatarVariant || resolved.matrixVariant}
        size={size}
        className="rounded-full"
      />
    );
  } else {
    innerAvatar = renderInitialFallback();
  }

  const resolvedFrame = isAnonymous
    ? null
    : preferExplicitProps || hasExplicitLiveFrame
    ? resolveCosmeticItemId(effectiveFrame, 'frame')
    : resolveCosmeticItemId(effectiveFrame, 'frame') ||
      resolveCosmeticItemId(frame, 'frame') ||
      resolveCosmeticItemId(frameId, 'frame') ||
      null;

  if (resolvedFrame) {
    return (
      <div
        className={`inline-flex items-center justify-center shrink-0 overflow-hidden ${className}`}
        style={{ width: size, height: size }}
        data-avatar-frame={resolvedFrame}
      >
        <AvatarFrame itemId={resolvedFrame} size={size} forceStatic={forceStatic}>
          <div className="w-full h-full rounded-full overflow-hidden flex items-center justify-center">
            {innerAvatar}
          </div>
        </AvatarFrame>
      </div>
    );
  }

  return (
    <div
      className={`inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 ${className}`}
      style={{ width: size, height: size }}
    >
      {innerAvatar}
    </div>
  );
});

export default BoardlyAvatar;

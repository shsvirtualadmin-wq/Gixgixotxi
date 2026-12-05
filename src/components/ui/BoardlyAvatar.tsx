import React, { useEffect, useState } from 'react';
import { MatrixAvatar } from '@/lib/matrixAvatars';
import { getDefaultAvatar, isValidAvatar, type MatrixAvatarVariant } from '@/lib/matrixAvatarsData';
import { isBlockedAvatarUrl, resolveSafeAvatarUrl } from '@/lib/userAvatarSerializer';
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
 * Resolves only free system dot-matrix avatar keys.
 * All store/locker cosmetic IDs (avatars, frames, rings) return null so users fall back cleanly
 * to their uploaded avatar or default Boardly avatar with no broken images or empty frames.
 */
export function resolveCosmeticItemId(
  val?: string | null,
  expectedSlot?: 'avatar' | 'frame'
): string | null {
  if (expectedSlot === 'frame') return null;
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed === 'none' || trimmed === 'null' || trimmed === 'undefined') {
    return null;
  }
  if (isExternalOrDataUrl(trimmed)) {
    return null;
  }
  if (isValidAvatar(trimmed)) {
    return trimmed;
  }
  return null;
}

export interface ResolvedUserAvatar {
  type: 'matrix' | 'image' | 'initial';
  storeAvatarId: null;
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

  // 1. Uploaded avatar_url (safe R2 / non-Google image URL)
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

  // 2. Free dot-matrix avatar key (if explicitly chosen)
  for (const cand of orderedCandidates) {
    const resolvedKey = resolveCosmeticItemId(cand, 'avatar');
    if (resolvedKey && isValidAvatar(resolvedKey)) {
      return {
        type: 'matrix',
        storeAvatarId: null,
        imageUrl: null,
        uid: cleanUid,
        matrixKey: resolvedKey,
        matrixVariant: matrix.variant,
        hasExplicitAvatar: true,
      };
    }
  }

  // 3. Default Boardly fallback (initial letter or deterministic dot-matrix avatar)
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

export function resolveUserAvatar(
  uid?: string | null,
  ...avatarCandidates: Array<string | null | undefined>
): ResolvedUserAvatar {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  const cached = cleanUid && cleanUid !== 'anonymous' ? getCachedPublicProfile(cleanUid) : null;

  const orderedCandidates: Array<string | null | undefined> = [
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
  avatarId?: string | null;
  equippedAvatarId?: string | null;
  frameId?: string | null;
  equippedFrameId?: string | null;
  fallbackInitials?: string | null;
  preferExplicitProps?: boolean;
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
 * Shared Boardly avatar component.
 * Store items, rings, and frames have been removed — users who had store cosmetics equipped
 * automatically fall back to their uploaded photo (if valid) or default Boardly avatar.
 */
export const BoardlyAvatar: React.FC<BoardlyAvatarProps> = React.memo(({
  uid,
  avatarUrl,
  avatar_url,
  photoURL,
  avatar,
  customAvatarUrl,
  customPhotoURL,
  alt,
  name,
  size: rawSize = 36,
  className = '',
  avatarKey,
  avatarVariant,
  isAnonymous = false,
  priority,
  loading = false,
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

  const candidates: Array<string | null | undefined> = isAnonymous
    ? []
    : preferExplicitProps
    ? [avatarUrl, avatar_url, customAvatarUrl, customPhotoURL, photoURL, avatar, avatarKey]
    : [
        liveProfile?.avatarUrl,
        liveProfile?.photoURL,
        liveProfile?.avatar,
        avatarUrl,
        avatar_url,
        customAvatarUrl,
        customPhotoURL,
        photoURL,
        avatar,
        avatarKey,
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

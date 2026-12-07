import React, { useEffect, useState } from 'react';
import { getDefaultAvatar, isValidAvatar, type MatrixAvatarVariant } from '@/lib/matrixAvatarsData';
import { isBlockedAvatarUrl, resolveSafeAvatarUrl } from '@/lib/userAvatarSerializer';
import {
  getAvatar,
  getUserDisplayInitial,
  readCachedUserMedia,
  subscribeUserMediaCache,
  type CachedUserMediaState,
  type UserMediaSubject,
} from '@/lib/userMedia';
import type { PlanTier } from '@/lib/planTier';
import { useAuth } from '@/contexts/AuthContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { useLiveUserProfile } from '@/hooks/useLiveUserProfile';
import { getCachedPublicProfile } from '@/services/publicProfileService';
import { SafeComponentBoundary } from '@/components/ui/SafeComponentBoundary';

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
  for (const ch of String(seed || 'B')) {
    h = (h * 31 + ch.charCodeAt(0)) % 360;
  }
  return h;
}

/**
 * Resolves only free system dot-matrix avatar keys.
 * All store/locker cosmetic IDs (avatars, frames, rings) return null so users fall back cleanly
 * to their uploaded avatar (if Pro/Plus/Max) or default Boardly avatar with no broken images.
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
  type: 'store' | 'matrix' | 'image' | 'initial';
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
  fallbackMode: 'matrix' | 'initial' = 'initial'
): ResolvedUserAvatar {
  const matrix = getDefaultAvatar(cleanUid);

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

  return {
    type: fallbackMode === 'matrix' ? 'matrix' : 'initial',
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

  const resolved = getAvatar(
    cached
      ? {
          ...cached,
          uid: cleanUid,
        }
      : null
  );

  if (resolved.kind === 'custom' && resolved.url) {
    return resolveAvatarFromCandidates(cleanUid, [resolved.url], 'initial');
  }

  return resolveAvatarFromCandidates(cleanUid, avatarCandidates, 'initial');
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
  const resolved = getAvatar(cached ? { ...cached, uid: cleanUid } : null);
  if (resolved.kind === 'custom' && resolved.url) {
    return resolveAvatarFromCandidates(cleanUid, [resolved.url], fallbackMode);
  }

  return resolveAvatarFromCandidates(cleanUid, [], fallbackMode);
}

export interface BoardlyAvatarProps {
  uid?: string | null;
  /** Optional full user/profile object used by getAvatar() to enforce plan rules cleanly. */
  user?: UserMediaSubject | null;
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
  isSelf?: boolean;
  priority?: number;
  loading?: boolean;
  avatarId?: string | null;
  equippedAvatarId?: string | null;
  frameId?: string | null;
  equippedFrameId?: string | null;
  fallbackInitials?: string | null;
  preferExplicitProps?: boolean;
  fallbackMode?: 'matrix' | 'initial';
  planTier?: PlanTier | string | null;
  isAdmin?: boolean;
  isGuest?: boolean;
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

function renderDefaultAvatarSurface(params: {
  size: number;
  isAnonymous: boolean;
  initialChar: string;
  hueSeed: string;
}): React.ReactNode {
  const { size, isAnonymous, initialChar, hueSeed } = params;
  const initialHue = computeInitialHue(hueSeed);
  const initialFontSize = Math.max(11, Math.round(size * 0.42));

  return (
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
              background: `linear-gradient(135deg, hsl(${initialHue} 72% 52%), hsl(${(initialHue + 42) % 360} 68% 36%))`,
              color: '#ffffff',
              fontSize: initialFontSize,
              lineHeight: 1,
            }
      }
      data-avatar-fallback="initial"
      data-avatar-source={isAnonymous ? 'anonymous' : 'default'}
      aria-hidden="true"
    >
      {initialChar}
    </span>
  );
}

function renderAvatarSkeletonSurface(size: number): React.ReactNode {
  return (
    <div
      className="w-full h-full rounded-full animate-pulse select-none bg-[var(--border)]/70"
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
      }}
      data-avatar-skeleton="true"
      aria-hidden="true"
    />
  );
}

interface ResolvedAvatarRenderState {
  showSkeleton: boolean;
  customUrl: string | null;
  displayName: string;
  hueSeed: string;
}

const OwnBoardlyAvatar: React.FC<{
  cleanUid: string;
  props: BoardlyAvatarProps;
  size: number;
}> = React.memo(function OwnBoardlyAvatar({ cleanUid, props, size }) {
  const authCtx = useAuth();
  const authStatus = authCtx?.authStatus ?? 'loading';
  const authUser = authCtx?.user ?? null;
  const authIsGuest = Boolean(props.isGuest ?? authCtx?.isGuest);
  const { profile: ownProfile } = useUserProfile();
  const effectivePlan = useEffectivePlan();

  const targetUid = cleanUid || (typeof authUser?.uid === 'string' ? authUser.uid.trim() : '');

  const [cachedMedia, setCachedMedia] = useState<CachedUserMediaState | null>(() =>
    !authIsGuest ? readCachedUserMedia(targetUid || undefined) : null
  );
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    if (authIsGuest) {
      setCachedMedia(null);
      return;
    }
    const sync = () => setCachedMedia(readCachedUserMedia(targetUid || undefined));
    sync();
    return subscribeUserMediaCache(sync);
  }, [targetUid, authIsGuest]);

  const isWaitingForOwnPlan =
    !authIsGuest &&
    (Boolean(props.loading) ||
      authStatus === 'loading' ||
      Boolean(effectivePlan?.loading));

  const displayName =
    props.name ||
    props.user?.displayName ||
    props.user?.display_name ||
    ownProfile?.display_name ||
    ownProfile?.displayName ||
    ownProfile?.username ||
    authUser?.displayName ||
    '';

  let state: ResolvedAvatarRenderState;

  if (authIsGuest) {
    state = {
      showSkeleton: false,
      customUrl: null,
      displayName,
      hueSeed: displayName || targetUid || 'B',
    };
  } else if (isWaitingForOwnPlan) {
    if (cachedMedia) {
      state = {
        showSkeleton: false,
        customUrl: cachedMedia.canUseCustom ? cachedMedia.avatarUrl : null,
        displayName,
        hueSeed: displayName || cachedMedia.uid || targetUid || 'B',
      };
    } else {
      state = {
        showSkeleton: true,
        customUrl: null,
        displayName,
        hueSeed: displayName || targetUid || 'B',
      };
    }
  } else {
    const mergedOwnSubject: UserMediaSubject = {
      ...(ownProfile && typeof ownProfile === 'object' ? ownProfile : {}),
      ...(props.user && typeof props.user === 'object' ? props.user : {}),
      uid: targetUid || undefined,
      customAvatarUrl:
        props.customAvatarUrl ??
        props.customPhotoURL ??
        props.user?.customAvatarUrl ??
        ownProfile?.customAvatarUrl ??
        null,
      avatarUrl:
        props.avatarUrl ??
        props.avatar_url ??
        props.user?.avatarUrl ??
        ownProfile?.avatarUrl ??
        null,
      photoURL:
        props.photoURL ??
        props.user?.photoURL ??
        ownProfile?.photoURL ??
        null,
      avatar: props.avatar ?? props.user?.avatar ?? ownProfile?.avatar ?? null,
    };

    const resolved = getAvatar(mergedOwnSubject, {
      planTier: props.planTier ?? effectivePlan?.subscriptionPlan ?? null,
      isAdmin:
        typeof props.isAdmin === 'boolean'
          ? props.isAdmin
          : Boolean(effectivePlan?.badgeIsAdmin || props.isSuperAdmin),
      isGuest: authIsGuest,
    });

    state = {
      showSkeleton: false,
      customUrl: resolved.kind === 'custom' ? resolved.url : null,
      displayName,
      hueSeed: displayName || targetUid || 'B',
    };
  }

  useEffect(() => {
    setImgFailed(false);
  }, [state.customUrl]);

  const initialChar = getUserDisplayInitial(
    { displayName: state.displayName },
    props.fallbackInitials
  );
  const isPriorityAvatar = Boolean(
    (typeof props.priority === 'number' && props.priority >= 5) || props.isSelf
  );

  let innerAvatar: React.ReactNode;
  if (state.showSkeleton) {
    innerAvatar = renderAvatarSkeletonSurface(size);
  } else if (state.customUrl && !imgFailed) {
    innerAvatar = (
      <img
        src={state.customUrl}
        alt={props.alt || (state.displayName ? `${state.displayName} avatar` : 'User avatar')}
        loading={isPriorityAvatar ? 'eager' : 'lazy'}
        decoding={isPriorityAvatar ? 'sync' : 'async'}
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover rounded-full select-none"
        data-avatar-source="custom"
      />
    );
  } else {
    innerAvatar = renderDefaultAvatarSurface({
      size,
      isAnonymous: false,
      initialChar,
      hueSeed: state.hueSeed,
    });
  }

  return (
    <div
      className={`inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 ${props.className || ''}`.trim()}
      style={{ width: size, height: size }}
      data-avatar-frame={props.frame || props.equippedFrameId || props.frameId || undefined}
    >
      {innerAvatar}
    </div>
  );
});

const OtherBoardlyAvatar: React.FC<{
  cleanUid: string;
  props: BoardlyAvatarProps;
  size: number;
}> = React.memo(function OtherBoardlyAvatar({ cleanUid, props, size }) {
  const isRealLookupUid = Boolean(
    cleanUid && cleanUid !== 'anonymous' && !cleanUid.startsWith('guest_')
  );
  const shouldLookupLive = Boolean(isRealLookupUid && !props.preferExplicitProps);
  const { profile: liveProfile, loaded } = useLiveUserProfile(shouldLookupLive ? cleanUid : null);
  const [imgFailed, setImgFailed] = useState(false);

  const safeUser = props.user && typeof props.user === 'object' ? props.user : null;

  const hasExplicitPlanInfo = Boolean(
    props.planTier !== undefined ||
      props.isAdmin === true ||
      props.isSuperAdmin === true ||
      props.isGuest === true ||
      safeUser?.plan ||
      safeUser?.planTier ||
      safeUser?.isPro !== undefined ||
      safeUser?.isPlus !== undefined ||
      safeUser?.isMax !== undefined ||
      safeUser?.isPremium !== undefined
  );

  const hasAnyCandidateUrl = Boolean(
    props.customAvatarUrl ||
      props.customPhotoURL ||
      props.avatarUrl ||
      props.avatar_url ||
      props.photoURL ||
      props.avatar ||
      safeUser?.customAvatarUrl ||
      safeUser?.avatarUrl ||
      safeUser?.avatar_url ||
      safeUser?.photoURL ||
      safeUser?.avatar
  );

  // While live plan/profile is still loading for another user without cached data, show neutral skeleton
  // rather than flashing a default avatar that later swaps to a Pro/Max custom avatar.
  const isWaitingForLive = Boolean(
    props.loading ||
      (shouldLookupLive && !loaded && !liveProfile && (!hasExplicitPlanInfo || hasAnyCandidateUrl))
  );

  const mergedSubject: UserMediaSubject = {
    ...(safeUser || {}),
    ...(liveProfile ? liveProfile : {}),
    uid: cleanUid || safeUser?.uid || liveProfile?.uid || undefined,
    customAvatarUrl:
      liveProfile?.customAvatarUrl ??
      props.customAvatarUrl ??
      props.customPhotoURL ??
      safeUser?.customAvatarUrl ??
      null,
    avatarUrl:
      liveProfile?.avatarUrl ??
      props.avatarUrl ??
      props.avatar_url ??
      safeUser?.avatarUrl ??
      safeUser?.avatar_url ??
      null,
    photoURL:
      liveProfile?.photoURL ??
      props.photoURL ??
      safeUser?.photoURL ??
      null,
    avatar: liveProfile?.avatar ?? props.avatar ?? safeUser?.avatar ?? null,
  };

  const resolved = getAvatar(mergedSubject, {
    planTier: props.planTier,
    isAdmin: props.isAdmin ?? props.isSuperAdmin,
    isGuest: props.isGuest,
  });

  const customUrl = resolved.kind === 'custom' ? resolved.url : null;

  useEffect(() => {
    setImgFailed(false);
  }, [customUrl]);

  const displayName =
    props.name ||
    liveProfile?.displayName ||
    liveProfile?.username ||
    safeUser?.displayName ||
    safeUser?.display_name ||
    safeUser?.name ||
    safeUser?.username ||
    '';

  const initialChar = getUserDisplayInitial({ displayName }, props.fallbackInitials);
  const isPriorityAvatar = Boolean(
    (typeof props.priority === 'number' && props.priority >= 5) || props.preferExplicitProps
  );

  let innerAvatar: React.ReactNode;
  if (isWaitingForLive) {
    innerAvatar = renderAvatarSkeletonSurface(size);
  } else if (customUrl && !imgFailed) {
    innerAvatar = (
      <img
        src={customUrl}
        alt={props.alt || (displayName ? `${displayName} avatar` : 'User avatar')}
        loading={isPriorityAvatar ? 'eager' : 'lazy'}
        decoding={isPriorityAvatar ? 'sync' : 'async'}
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover rounded-full select-none"
        data-avatar-source="custom"
      />
    );
  } else {
    innerAvatar = renderDefaultAvatarSurface({
      size,
      isAnonymous: false,
      initialChar,
      hueSeed: displayName || cleanUid || 'B',
    });
  }

  return (
    <div
      className={`inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 ${props.className || ''}`.trim()}
      style={{ width: size, height: size }}
      data-avatar-frame={props.frame || props.equippedFrameId || props.frameId || undefined}
    >
      {innerAvatar}
    </div>
  );
});

const BoardlyAvatarInner: React.FC<BoardlyAvatarProps> = React.memo(function BoardlyAvatarInner(
  props
) {
  const authCtx = useAuth();
  const authUid = typeof authCtx?.user?.uid === 'string' ? authCtx.user.uid.trim() : '';
  const size = normalizeAvatarSize(props.size);
  const anon = Boolean(props.isAnonymous || props.user?.isAnonymous || props.uid === 'anonymous');

  if (anon) {
    return (
      <div
        className={`inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 ${props.className || ''}`.trim()}
        style={{ width: size, height: size }}
      >
        {renderDefaultAvatarSurface({
          size,
          isAnonymous: true,
          initialChar: '?',
          hueSeed: 'anonymous',
        })}
      </div>
    );
  }

  const cleanUid =
    typeof props.uid === 'string' && props.uid.trim()
      ? props.uid.trim()
      : typeof props.user?.uid === 'string' && props.user.uid.trim()
      ? props.user.uid.trim()
      : '';

  const isOwnTarget = Boolean(
    props.isSelf || (authUid && cleanUid && cleanUid === authUid)
  );

  if (isOwnTarget) {
    return <OwnBoardlyAvatar cleanUid={cleanUid} props={props} size={size} />;
  }

  return <OtherBoardlyAvatar cleanUid={cleanUid} props={props} size={size} />;
});

/**
 * Single canonical avatar renderer across Boardly (re-exported as <UserAvatar /> and <Avatar />).
 * - Free / Guest / downgraded users ALWAYS render the canonical default Boardly PFP everywhere.
 * - Pro / Plus / Max / Admin users render their custom uploaded PFP everywhere, falling back to default if unset.
 * - Never renders Google photoURLs.
 * - Uses localStorage cache for instant paint on reload and neutral skeleton when loading with no cache.
 */
export const BoardlyAvatar: React.FC<BoardlyAvatarProps> = React.memo(function BoardlyAvatar(
  props
) {
  const size = normalizeAvatarSize(props.size);
  const fallbackInitial = getUserDisplayInitial(
    { displayName: props.name || props.user?.displayName || null },
    props.fallbackInitials
  );
  return (
    <SafeComponentBoundary
      name="Avatar"
      resetKey={props.uid ?? props.user?.uid ?? null}
      fallback={
        <div
          className={`inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 ${props.className || ''}`.trim()}
          style={{ width: size, height: size }}
        >
          {renderDefaultAvatarSurface({
            size,
            isAnonymous: Boolean(props.isAnonymous),
            initialChar: props.isAnonymous ? '?' : fallbackInitial,
            hueSeed: props.name || props.uid || 'B',
          })}
        </div>
      }
    >
      <BoardlyAvatarInner {...props} />
    </SafeComponentBoundary>
  );
});

export default BoardlyAvatar;

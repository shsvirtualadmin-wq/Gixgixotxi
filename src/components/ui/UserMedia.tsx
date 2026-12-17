import React, { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { useLiveUserProfile } from '@/hooks/useLiveUserProfile';
import {
  canUseCustomMedia,
  getAvatar,
  getBanner,
  readCachedUserMedia,
  subscribeUserMediaCache,
  type CachedUserMediaState,
  type UserMediaSubject,
} from '@/lib/userMedia';
import type { PlanTier } from '@/lib/planTier';
import { SafeComponentBoundary } from '@/components/ui/SafeComponentBoundary';
import { BoardlyAvatar, type BoardlyAvatarProps } from '@/components/ui/BoardlyAvatar';


export { canUseCustomMedia, getAvatar, getBanner };
export type { UserMediaSubject };

export interface AvatarProps {
  user?: UserMediaSubject | null;
  uid?: string | null;
  name?: string | null;
  alt?: string;
  size?: BoardlyAvatarProps['size'];
  className?: string;
  fallbackInitials?: string | null;
  isAnonymous?: boolean;
  isSelf?: boolean;
  loading?: boolean;
  priority?: number;
  planTier?: PlanTier | string | null;
  isAdmin?: boolean;
  isGuest?: boolean;
  preferExplicitProps?: boolean;
}

export interface BannerProps {
  user?: UserMediaSubject | null;
  uid?: string | null;
  alt?: string;
  className?: string;
  isSelf?: boolean;
  loading?: boolean;
  planTier?: PlanTier | string | null;
  isAdmin?: boolean;
  isGuest?: boolean;
  preferExplicitProps?: boolean;
  children?: React.ReactNode;
}

export const AvatarSkeleton: React.FC<{
  size?: number;
  className?: string;
}> = React.memo(function AvatarSkeleton({ size = 36, className = '' }) {
  return (
    <div
      className={`inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 ${className}`.trim()}
      style={{ width: size, height: size }}
      data-avatar-skeleton="true"
      aria-hidden="true"
    >
      <div
        className="w-full h-full rounded-full animate-pulse select-none bg-[var(--border)]/70"
        style={{ width: size, height: size }}
      />
    </div>
  );
});

export const BannerSkeleton: React.FC<{
  className?: string;
}> = React.memo(function BannerSkeleton({ className = 'h-32 sm:h-40 w-full' }) {
  return (
    <div
      className={`relative overflow-hidden bg-[var(--border)]/60 animate-pulse ${className}`.trim()}
      data-banner-skeleton="true"
      aria-hidden="true"
    />
  );
});

export const DefaultBannerSurface: React.FC<{
  className?: string;
  children?: React.ReactNode;
}> = React.memo(function DefaultBannerSurface({
  className = 'h-32 sm:h-40 w-full',
  children,
}) {
  return (
    <div
      className={`relative overflow-hidden bg-neutral-950 ${className}`.trim()}
      data-banner-source="default"
    >
      <div aria-hidden="true" className="absolute inset-0" style={{
        background: 'radial-gradient(ellipse at 75% 120%, var(--bodi-violet-glow,#916aff), transparent 60%), linear-gradient(120deg, #15112d, var(--bodi-violet-deep,#5921cc))'
      }}>
        {[0,1,2,3,4].map(i=><span key={i} className="absolute rounded-full border border-white/20"
          style={{width:'78%',aspectRatio:'1',right:(-30+i*6)+'%',top:(-115+i*13)+'%'}} />)}
      </div>
      <img alt="" aria-hidden="true" src="/bodi-proud.webp" className="absolute end-[7%] top-[6%] h-[87%] w-auto object-contain -rotate-6" />
      {children}
    </div>
  );
});

/**
 * Canonical shared <Avatar /> component backed by getAvatar() + BoardlyAvatar.
 * - Free / guest / downgraded users ALWAYS render the default Boardly PFP.
 * - Pro / Plus / Max / Admin users render their custom uploaded avatar if set, else default.
 * - Never falls back to Google photoURL.
 * - Renders instantly from localStorage cache for the signed-in user; renders a neutral skeleton while loading with no cache.
 */
export const Avatar: React.FC<AvatarProps> = React.memo(function Avatar({
  user,
  uid,
  name,
  alt,
  size = 40,
  className = '',
  fallbackInitials,
  isAnonymous,
  isSelf = false,
  loading = false,
  priority,
  planTier,
  isAdmin,
  isGuest,
  preferExplicitProps = false,
}) {
  const safeUser = user && typeof user === 'object' ? user : null;
  const resolvedUid =
    typeof uid === 'string' && uid.trim()
      ? uid.trim()
      : typeof safeUser?.uid === 'string' && safeUser.uid.trim()
      ? safeUser.uid.trim()
      : typeof safeUser?.id === 'string' && safeUser.id.trim()
      ? safeUser.id.trim()
      : null;

  return (
    <BoardlyAvatar
      uid={resolvedUid}
      user={safeUser}
      name={name ?? safeUser?.displayName ?? safeUser?.display_name ?? safeUser?.name ?? safeUser?.username ?? null}
      alt={alt}
      avatarUrl={safeUser?.avatarUrl ?? safeUser?.avatar_url ?? null}
      customAvatarUrl={safeUser?.customAvatarUrl ?? null}
      photoURL={safeUser?.photoURL ?? null}
      avatar={safeUser?.avatar ?? null}
      size={size}
      className={className}
      fallbackInitials={fallbackInitials}
      isAnonymous={Boolean(isAnonymous ?? safeUser?.isAnonymous)}
      isSelf={isSelf}
      loading={loading}
      priority={priority}
      planTier={planTier}
      isAdmin={isAdmin}
      isGuest={isGuest}
      preferExplicitProps={preferExplicitProps}
    />
  );
});

const OwnLiveBanner: React.FC<{
  uid: string;
  user?: UserMediaSubject | null;
  alt?: string;
  className: string;
  loading: boolean;
  explicitPlanTier?: PlanTier | string | null;
  explicitIsAdmin?: boolean;
  explicitIsGuest?: boolean;
  preferExplicitProps?: boolean;
  children?: React.ReactNode;
}> = React.memo(function OwnLiveBanner({
  uid,
  user,
  alt,
  className,
  loading,
  explicitPlanTier,
  explicitIsAdmin,
  explicitIsGuest,
  preferExplicitProps,
  children,
}) {
  const authCtx = useAuth();
  const authStatus = authCtx?.authStatus ?? 'loading';
  const authIsGuest = Boolean(explicitIsGuest ?? authCtx?.isGuest);
  const { profile: ownProfile } = useUserProfile();
  const effectivePlan = useEffectivePlan();

  const [cachedMedia, setCachedMedia] = useState<CachedUserMediaState | null>(() =>
    !authIsGuest ? readCachedUserMedia(uid || undefined) : null
  );
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    if (authIsGuest) {
      setCachedMedia(null);
      return;
    }
    const sync = () => setCachedMedia(readCachedUserMedia(uid || undefined));
    sync();
    return subscribeUserMediaCache(sync);
  }, [uid, authIsGuest]);

  const isLoadingOwn =
    !authIsGuest &&
    !preferExplicitProps &&
    (loading || authStatus === 'loading' || Boolean(effectivePlan?.loading));

  let resolvedUrl: string | null = null;
  let showSkeleton = false;

  if (authIsGuest) {
    resolvedUrl = null;
  } else if (isLoadingOwn) {
    if (cachedMedia) {
      resolvedUrl = cachedMedia.canUseCustom ? cachedMedia.bannerUrl : null;
    } else {
      showSkeleton = true;
    }
  } else {
    const merged: UserMediaSubject = {
      ...(ownProfile && typeof ownProfile === 'object' ? ownProfile : {}),
      ...(user && typeof user === 'object' ? user : {}),
      uid: uid || ownProfile?.uid || user?.uid || undefined,
    };
    const resolved = getBanner(merged, {
      planTier: explicitPlanTier ?? effectivePlan?.subscriptionPlan ?? null,
      isAdmin:
        typeof explicitIsAdmin === 'boolean'
          ? explicitIsAdmin
          : Boolean(effectivePlan?.badgeIsAdmin),
      isGuest: authIsGuest,
    });
    resolvedUrl = resolved.kind === 'custom' ? resolved.url : null;
  }

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl]);

  if (showSkeleton) {
    return <BannerSkeleton className={className} />;
  }

  if (resolvedUrl && !imgFailed) {
    return (
      <div
        className={`relative overflow-hidden bg-[#18181f] ${className}`.trim()}
        data-banner-source="custom"
      >
        <img
          src={resolvedUrl}
          alt={alt || 'Profile banner'}
          loading="eager"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover select-none"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/55 to-transparent" />
        {children}
      </div>
    );
  }

  return <DefaultBannerSurface className={className}>{children}</DefaultBannerSurface>;
});

const OtherLiveBanner: React.FC<{
  uid: string;
  user?: UserMediaSubject | null;
  alt?: string;
  className: string;
  loading: boolean;
  planTier?: PlanTier | string | null;
  isAdmin?: boolean;
  isGuest?: boolean;
  preferExplicitProps?: boolean;
  children?: React.ReactNode;
}> = React.memo(function OtherLiveBanner({
  uid,
  user,
  alt,
  className,
  loading,
  planTier,
  isAdmin,
  isGuest,
  preferExplicitProps,
  children,
}) {
  const { profile: liveProfile, loaded } = useLiveUserProfile(preferExplicitProps ? null : uid);
  const [imgFailed, setImgFailed] = useState(false);

  const safeUser = user && typeof user === 'object' ? user : null;
  const isWaitingForLive =
    !preferExplicitProps &&
    Boolean(uid && uid !== 'anonymous' && !uid.startsWith('guest_')) &&
    !loaded &&
    !liveProfile &&
    !safeUser?.plan &&
    !safeUser?.planTier &&
    planTier === undefined;

  const merged: UserMediaSubject | null =
    liveProfile || safeUser
      ? {
          ...(safeUser || {}),
          ...(liveProfile && !preferExplicitProps ? liveProfile : {}),
          uid: uid || safeUser?.uid || liveProfile?.uid || undefined,
        }
      : null;

  const resolved = getBanner(merged, {
    planTier,
    isAdmin,
    isGuest,
  });

  const resolvedUrl = resolved.kind === 'custom' ? resolved.url : null;

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl]);

  if (loading || isWaitingForLive) {
    return <BannerSkeleton className={className} />;
  }

  if (resolvedUrl && !imgFailed) {
    return (
      <div
        className={`relative overflow-hidden bg-[#18181f] ${className}`.trim()}
        data-banner-source="custom"
      >
        <img
          src={resolvedUrl}
          alt={alt || 'Profile banner'}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover select-none"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/55 to-transparent" />
        {children}
      </div>
    );
  }

  return <DefaultBannerSurface className={className}>{children}</DefaultBannerSurface>;
});

const BannerInner: React.FC<BannerProps> = React.memo(function BannerInner({
  user,
  uid,
  alt,
  className = 'h-32 sm:h-40 w-full',
  isSelf = false,
  loading = false,
  planTier,
  isAdmin,
  isGuest,
  preferExplicitProps = false,
  children,
}) {
  const authCtx = useAuth();
  const authUid = typeof authCtx?.user?.uid === 'string' ? authCtx.user.uid.trim() : '';
  const safeUser = user && typeof user === 'object' ? user : null;
  const cleanUid =
    typeof uid === 'string' && uid.trim()
      ? uid.trim()
      : typeof safeUser?.uid === 'string' && safeUser.uid.trim()
      ? safeUser.uid.trim()
      : '';

  const isTargetSelf = Boolean(
    isSelf || (authUid && cleanUid && cleanUid === authUid)
  );

  if (isTargetSelf) {
    return (
      <OwnLiveBanner
        uid={cleanUid || authUid}
        user={safeUser}
        alt={alt}
        className={className}
        loading={loading}
        explicitPlanTier={planTier}
        explicitIsAdmin={isAdmin}
        explicitIsGuest={isGuest}
        preferExplicitProps={preferExplicitProps}
      >
        {children}
      </OwnLiveBanner>
    );
  }

  return (
    <OtherLiveBanner
      uid={cleanUid}
      user={safeUser}
      alt={alt}
      className={className}
      loading={loading}
      planTier={planTier}
      isAdmin={isAdmin}
      isGuest={isGuest}
      preferExplicitProps={preferExplicitProps}
    >
      {children}
    </OtherLiveBanner>
  );
});

/**
 * Canonical shared <Banner /> component backed by getBanner().
 * - Free / guest / downgraded users ALWAYS render the canonical default Boardly banner.
 * - Pro / Plus / Max / Admin users render their custom uploaded banner if set, else default.
 * - Renders instantly from localStorage cache for the signed-in user; renders a neutral skeleton while loading with no cache.
 */
export const Banner: React.FC<BannerProps> = React.memo(function Banner(props) {
  return (
    <SafeComponentBoundary
      name="Banner"
      resetKey={props.uid ?? props.user?.uid ?? null}
      fallback={<DefaultBannerSurface className={props.className}>{props.children}</DefaultBannerSurface>}
    >
      <BannerInner {...props} />
    </SafeComponentBoundary>
  );
});

export default { Avatar, Banner, getAvatar, getBanner, canUseCustomMedia };

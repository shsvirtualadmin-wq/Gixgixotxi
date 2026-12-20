import React from 'react';
import { BoardlyAvatar, type BoardlyAvatarProps } from '@/components/ui/BoardlyAvatar';
import type { UserMediaSubject } from '@/lib/userMedia';
import type { PlanTier } from '@/lib/planTier';

export interface UserAvatarSubject extends UserMediaSubject {
  uid?: string | null;
  id?: string | null;
  authorUid?: string | null;
  displayName?: string | null;
  name?: string | null;
  authorName?: string | null;
  username?: string | null;
  equippedAvatar?: string | null;
  authorEquippedAvatar?: string | null;
  avatar?: string | null;
  authorAvatar?: string | null;
  avatarUrl?: string | null;
  avatar_url?: string | null;
  authorAvatarUrl?: string | null;
  photoURL?: string | null;
  authorPhotoURL?: string | null;
  frame?: string | null;
  equippedFrame?: string | null;
  authorFrame?: string | null;
  customRole?: string | null;
  equipped?: {
    avatar?: string | null;
    frame?: string | null;
    banner?: string | null;
    nameplate?: string | null;
    effect?: string | null;
  } | null;
  isAnonymous?: boolean;
}

export interface UserAvatarProps {
  user?: UserAvatarSubject | null;
  size?: BoardlyAvatarProps['size'];
  className?: string;
  forceStatic?: boolean;
  priority?: number;
  loading?: boolean;
  preferExplicitProps?: boolean;
  isAnonymous?: boolean;
  isSelf?: boolean;
  planTier?: PlanTier | string | null;
  isAdmin?: boolean;
  isGuest?: boolean;
  fallbackMode?: 'initial' | 'matrix';
  fallbackInitials?: string | null;
  unframed?: boolean;
}

/**
 * Canonical shared <UserAvatar user size /> component used across Boardly
 * (Sidebar, AppHeader, Commons Feed/Composer/Posts/Comments/Replies/Stories/Search, Profile, Leaderboards).
 *
 * Enforces the single source of truth via userMedia.ts getAvatar():
 *  - Free / guest / downgraded users ALWAYS render the canonical default Boardly PFP.
 *  - Pro / Plus / Max / Admin users render their custom uploaded PFP if set, otherwise default.
 *  - Never falls back to Google photoURL.
 *  - Renders instantly from localStorage cache for the signed-in user, or a neutral skeleton while loading with no cache.
 */
export const UserAvatar: React.FC<UserAvatarProps> = React.memo(({
  user,
  size = 40,
  className = '',
  forceStatic = false,
  priority,
  loading = false,
  preferExplicitProps = false,
  isAnonymous,
  isSelf = false,
  planTier,
  isAdmin,
  isGuest,
  fallbackMode = 'matrix',
  fallbackInitials,
  unframed = false,
}) => {
  const safeUser = user && typeof user === 'object' ? user : null;
  const anon = Boolean(isAnonymous ?? safeUser?.isAnonymous);
  const uid = anon ? null : safeUser?.uid ?? safeUser?.authorUid ?? safeUser?.id ?? null;
  const displayName =
    safeUser?.displayName ??
    safeUser?.display_name ??
    safeUser?.name ??
    safeUser?.authorName ??
    safeUser?.username ??
    null;
  const equippedAvatar = anon
    ? null
    : safeUser?.equipped?.avatar ??
      safeUser?.equippedAvatar ??
      safeUser?.authorEquippedAvatar ??
      null;
  const avatar = anon ? null : safeUser?.avatar ?? safeUser?.authorAvatar ?? null;
  const avatarUrl = anon
    ? null
    : safeUser?.customAvatarUrl ??
      safeUser?.avatar_url ??
      safeUser?.avatarUrl ??
      safeUser?.authorAvatarUrl ??
      safeUser?.photoURL ??
      safeUser?.authorPhotoURL ??
      null;
  const frame = anon
    ? null
    : safeUser?.equipped?.frame ??
      safeUser?.equippedFrame ??
      safeUser?.frame ??
      safeUser?.authorFrame ??
      null;

  return (
    <BoardlyAvatar
      uid={uid}
      user={safeUser}
      name={displayName}
      equippedAvatar={equippedAvatar}
      avatar={avatar}
      avatarUrl={avatarUrl}
      frame={frame}
      size={size}
      className={className}
      forceStatic={forceStatic}
      priority={priority}
      loading={loading}
      preferExplicitProps={preferExplicitProps}
      isAnonymous={anon}
      isSelf={isSelf}
      planTier={planTier}
      isAdmin={isAdmin}
      isGuest={isGuest}
      fallbackMode={fallbackMode}
      fallbackInitials={fallbackInitials}
      unframed={unframed}
    />
  );
});

export default UserAvatar;

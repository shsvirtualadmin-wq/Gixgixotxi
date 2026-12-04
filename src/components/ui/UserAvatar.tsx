import React from 'react';
import { BoardlyAvatar, type BoardlyAvatarProps } from '@/components/ui/BoardlyAvatar';

export interface UserAvatarSubject {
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
  equipped?: {
    avatar?: string | null;
    frame?: string | null;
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
  fallbackMode?: 'initial' | 'matrix';
  fallbackInitials?: string | null;
}

/**
 * Canonical shared <UserAvatar user size /> component used across Boardly
 * (Sidebar, AppHeader, Commons Feed/Composer/Posts/Comments/Replies/Stories/Search, Messages, Profile).
 *
 * Resolution order:
 *  1. Equipped Locker avatar (store cosmetic `pfp_*`/`eclipse-wyrm` or chosen free dot-matrix key)
 *  2. Uploaded `avatar_url` (with graceful onError fallback)
 *  3. Initial-letter fallback (with deterministic hue)
 * Always renders the user's equipped frame/ring when present.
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
  fallbackMode = 'initial',
  fallbackInitials,
}) => {
  const anon = Boolean(isAnonymous ?? user?.isAnonymous);
  const uid = anon ? null : user?.uid ?? user?.authorUid ?? user?.id ?? null;
  const displayName =
    user?.displayName ?? user?.name ?? user?.authorName ?? user?.username ?? null;
  const equippedAvatar = anon
    ? null
    : user?.equipped?.avatar ??
      user?.equippedAvatar ??
      user?.authorEquippedAvatar ??
      null;
  const avatar = anon ? null : user?.avatar ?? user?.authorAvatar ?? null;
  const avatarUrl = anon
    ? null
    : user?.avatar_url ??
      user?.avatarUrl ??
      user?.authorAvatarUrl ??
      user?.photoURL ??
      user?.authorPhotoURL ??
      null;
  const frame = anon
    ? null
    : user?.equipped?.frame ??
      user?.equippedFrame ??
      user?.frame ??
      user?.authorFrame ??
      null;

  return (
    <BoardlyAvatar
      uid={uid}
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
      fallbackMode={fallbackMode}
      fallbackInitials={fallbackInitials}
    />
  );
});

export default UserAvatar;

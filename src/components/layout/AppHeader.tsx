import { useQueryClient } from '@tanstack/react-query';
import { Navbar } from './Navbar';
import './siteHeader.css';
import './studyUI.css';
import { buildLoginRedirectUrl, buildSignupRedirectUrl } from '@/utils/routeGuards';
import { Logo } from '@/components/ui/Logo';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useTheme } from '@/hooks/useTheme';
import { useWallet } from '@/hooks/useWallet';
import { useUnreadNotificationsCount } from '@/hooks/useUnreadNotificationsCount';
import { getEquippedLoadout } from '@/utils/userStateSource';
import { sanitizeStudentDisplayName } from '@/utils/privacy';
import { prefetchTabRouteAndData } from '@/lib/routePrefetch';
import { resolveCosmeticItemId } from '@/components/ui/BoardlyAvatar';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { DashboardIcon } from '@/components/dashboard/home/DashboardIcons';
import {
  getCachedPublicProfile,
  subscribePublicProfile,
  type PublicUserProfile,
} from '@/services/publicProfileService';
import { PlanBadge } from './PlanBadge';

/**
 * Single shared sticky AppHeader for all main Boardly screens
 * (Dashboard, Commons, Messages, Streak, Crew, etc.).
 *
 * Fixed height, never unmounts during pull-to-refresh, and stabilizes avatar
 * and plan badge rendering without dark flashes or layout shift.
 */
export const AppHeader: React.FC = React.memo(function AppHeader() {
  const { user, authStatus } = useAuth();
  const member = Boolean(user) || authStatus === 'authenticated';
  return (
    <header className="bah-bar" data-app-header="true" data-scroll-hide-top="true">
      <div className="bah-inner">
        <Link to={member ? '/dashboard' : '/'} className="bah-brand" aria-label="Boardly Home">
          <Logo compact height="clamp(18px, calc(10vw - 14px), 26px)" aria-hidden="true" />
        </Link>
        {member ? <MemberControls /> : authStatus === 'unauthenticated' ? <VisitorControls /> : null}
        {!member && authStatus === 'unauthenticated' && <Navbar member={false} />}
      </div>
    </header>
  );
});

function VisitorControls() {
  const { pathname, search, hash } = useLocation();
  const signInUrl = buildLoginRedirectUrl(pathname, search, hash);
  const { canChangeTheme, isDark, toggle } = useTheme();
  return (
    <>
      <span className="bah-sp" />
      <Link className="bah-signin" to={signInUrl}>
        Sign In
      </Link>
      <Link className="bah-start" to={buildSignupRedirectUrl(pathname, search, hash)}>
        Get Started
      </Link>
      {canChangeTheme && (<button type="button" className="bah-rb" aria-label="Toggle theme" onClick={() => toggle()}>
        <DashboardIcon name={isDark ? 'sun' : 'moon'} size={20} />
      </button>)}
    </>
  );
}

function MemberControls() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { authStatus } = useAuth();
  const { user, profile } = useUserProfile();
  const { canChangeTheme, isDark, toggle: toggleTheme } = useTheme();
  const { equipped } = useWallet();
  const unreadNotifications = useUnreadNotificationsCount();
  const isNotificationsActive =
    location.pathname === '/dashboard/notifications' || location.pathname === '/notifications';

  const uid = user?.uid || profile?.uid || '';

  const [livePublicProfile, setLivePublicProfile] = useState<PublicUserProfile | null>(() =>
    uid && uid !== 'anonymous' ? getCachedPublicProfile(uid) : null,
  );

  useEffect(() => {
    if (!uid || uid === 'anonymous') {
      setLivePublicProfile(null);
      return;
    }
    const cached = getCachedPublicProfile(uid);
    if (cached) {
      setLivePublicProfile(cached);
    }
    return subscribePublicProfile(uid, (updated) => {
      setLivePublicProfile(updated);
    });
  }, [uid]);

  const headerLoadout = useMemo(
    () =>
      getEquippedLoadout({
        uid: user?.uid,
        equipped,
        avatar: (profile as Record<string, unknown> | null)?.avatar as string | undefined,
        equippedAvatar: (profile as Record<string, unknown> | null)?.equippedAvatar as string | undefined,
        equippedFrame: (profile as Record<string, unknown> | null)?.equippedFrame as string | undefined,
        photoURL: profile?.photoURL || null,
      }),
    [user?.uid, equipped, profile],
  );

  // Resolve real equipped avatar ID (store cosmetic or chosen dot-matrix preset).
  // Retain the last resolved avatar for the same uid across transient refreshes to prevent dark flicker.
  const lastAvatarRef = useRef<{
    uid: string;
    avatarId: string | null;
    photoURL: string | null;
    frameId: string | null;
  }>({ uid: '', avatarId: null, photoURL: null, frameId: null });

  const rawEquippedAvatarId = useMemo(() => {
    const candidates: Array<string | null | undefined> = [
      livePublicProfile?.equipped?.avatar,
      livePublicProfile?.equippedAvatar,
      headerLoadout.avatar,
      (profile as Record<string, unknown> | null)?.equippedAvatar as string | undefined,
      (profile as Record<string, unknown> | null)?.avatar as string | undefined,
      livePublicProfile?.avatar,
      livePublicProfile?.avatarUrl,
    ];
    for (const cand of candidates) {
      const resolved = resolveCosmeticItemId(cand, 'avatar');
      if (resolved) return resolved;
    }
    return null;
  }, [headerLoadout.avatar, livePublicProfile, profile]);

  const rawFrameId = useMemo(() => {
    const frameCand =
      livePublicProfile?.equipped?.frame ?? livePublicProfile?.equippedFrame ?? headerLoadout.frame ?? null;
    return resolveCosmeticItemId(frameCand, 'frame');
  }, [headerLoadout.frame, livePublicProfile]);

  if (uid && lastAvatarRef.current.uid !== uid) {
    lastAvatarRef.current = {
      uid,
      avatarId: rawEquippedAvatarId,
      photoURL: headerLoadout.photoURL || null,
      frameId: rawFrameId,
    };
  } else if (uid) {
    if (rawEquippedAvatarId) lastAvatarRef.current.avatarId = rawEquippedAvatarId;
    if (headerLoadout.photoURL) lastAvatarRef.current.photoURL = headerLoadout.photoURL;
    if (rawFrameId !== null) lastAvatarRef.current.frameId = rawFrameId;
  } else if (!uid && authStatus === 'unauthenticated') {
    lastAvatarRef.current = { uid: '', avatarId: null, photoURL: null, frameId: null };
  }

  const resolvedEquippedAvatarId =
    rawEquippedAvatarId ?? (uid && lastAvatarRef.current.uid === uid ? lastAvatarRef.current.avatarId : null);
  const resolvedPhotoURL =
    headerLoadout.photoURL ??
    (uid && lastAvatarRef.current.uid === uid ? lastAvatarRef.current.photoURL : null);
  const resolvedFrameId =
    rawFrameId ?? (uid && lastAvatarRef.current.uid === uid ? lastAvatarRef.current.frameId : null);

  const avatarInitial = useMemo(() => {
    const rawDisplayName = (
      profile?.display_name ||
      profile?.displayName ||
      profile?.realName ||
      profile?.name ||
      user?.displayName ||
      ''
    ).trim();
    const cleanFullName =
      rawDisplayName && rawDisplayName.toLowerCase() !== 'student'
        ? sanitizeStudentDisplayName(rawDisplayName, profile?.shortId || user?.uid)
        : profile?.username
          ? `@${profile.username}`
          : '';
    const firstName =
      cleanFullName && cleanFullName.toLowerCase() !== 'student' ? cleanFullName.split(' ')[0] || '' : '';
    const source = (firstName || cleanFullName || profile?.username || user?.email || 'B')
      .replace(/^@/, '')
      .trim();
    return (source[0] || 'B').toUpperCase();
  }, [profile, user?.displayName, user?.email, user?.uid]);

  const warmProfile = () => {
    prefetchTabRouteAndData('profile', user?.uid);
    if (!user || user.isAnonymous || user.uid.startsWith('guest_')) return;
    const id = user.uid;
    void import('@/services/followService').then(({getCanonicalFollowList}) =>
      Promise.all([getCanonicalFollowList(id, 'followers'), getCanonicalFollowList(id, 'following')])
    ).catch(() => {});
    void import('@/components/profile/useProfileLevel').then(({levelQuery}) =>
      client.prefetchQuery(levelQuery(id, true))
    ).catch(() => {});
  };

  const handleOpenProfile = useCallback(() => {
    if (user || profile?.uid || authStatus === 'loading' || authStatus === 'authenticated') {
      navigate('/profile');
    } else {
      navigate('/login');
    }
  }, [user, profile?.uid, authStatus, navigate]);

  const desktopHeaderLabel = useMemo(() => {
    const path = location.pathname;
    if (path.startsWith('/dashboard/commons') || path.startsWith('/commons') || path === '/saved') {
      return 'Boardly Commons';
    }
    if (path.startsWith('/dashboard/streak')) {
      return 'Study Streaks';
    }
    if (path.startsWith('/dashboard/notifications') || path === '/notifications') {
      return 'Notifications';
    }
    if (path.startsWith('/dashboard/ai')) {
      return 'AI Mentors';
    }
    if (path.startsWith('/dashboard/formulas') || path.startsWith('/formulas')) {
      return 'Formula Vault';
    }
    if (path.startsWith('/dashboard/leaderboard') || path.startsWith('/leaderboard')) {
      return 'Leaderboard';
    }
    if (path.startsWith('/dashboard/practice') || path.startsWith('/practice')) {
      return 'Practice Tests';
    }
    const hour = new Date().getHours();
    const salutation = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const rawName = (
      profile?.display_name ||
      profile?.displayName ||
      profile?.realName ||
      profile?.name ||
      user?.displayName ||
      ''
    ).trim();
    const cleanName =
      rawName && rawName.toLowerCase() !== 'student'
        ? sanitizeStudentDisplayName(rawName, profile?.shortId || user?.uid).split(' ')[0] || ''
        : '';
    return cleanName ? `${salutation}, ${cleanName}` : salutation;
  }, [location.pathname, profile, user?.displayName, user?.uid]);

  return (
    <>
      <span className="bah-plan">
        <PlanBadge />
      </span>
      <span className="bah-desktop-greeting" aria-hidden="true">
        {desktopHeaderLabel}
      </span>

      <span className="bah-sp" aria-hidden="true" />

      <button
        type="button"
        className={`bah-rb${isNotificationsActive ? ' bah-rb--on' : ''}`}
        aria-current={isNotificationsActive ? 'page' : undefined}
        aria-label={
          unreadNotifications > 0 ? `Notifications (${unreadNotifications} unread)` : 'Notifications'
        }
        onClick={() => navigate('/dashboard/notifications')}
      >
        <DashboardIcon
          name="bell"
          size={20}
          className={unreadNotifications > 0 && !isNotificationsActive ? 'bah-bell-ring' : ''}
        />
        {unreadNotifications > 0 && <i className="bah-bd" aria-hidden="true" />}
      </button>

      {canChangeTheme && (<button
        type="button"
        className="bah-rb"
        data-testid="app-header-theme-toggle"
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        onClick={toggleTheme}
      >
        <DashboardIcon name={isDark ? 'sun' : 'moon'} size={20} />
      </button>)}

      <button
        type="button"
        className={`bah-av${resolvedEquippedAvatarId || resolvedPhotoURL ? ' bah-av--equipped' : ''}`}
        aria-label="Open profile"
        onPointerEnter={warmProfile}
        onFocus={warmProfile}
        onClick={handleOpenProfile}
      >
        <UserAvatar
          isSelf
          user={{
            uid: uid || undefined,
            displayName:
              profile?.display_name ||
              profile?.displayName ||
              profile?.realName ||
              profile?.name ||
              user?.displayName ||
              profile?.username ||
              undefined,
            equippedAvatar: resolvedEquippedAvatarId,
            avatarUrl: resolvedPhotoURL,
            frame: resolvedFrameId,
          }}
          priority={10}
          fallbackInitials={avatarInitial}
          size={42}
          className="bah-av-media"
        />
      </button>
    </>
  );
}

export default AppHeader;

import React, { useCallback, useEffect, useMemo, useState, memo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Compass,
  LayoutDashboard,
  MessageCircle,
  Sparkles,
  Flame,
  Users,
  Settings,
  BookOpen,
  Trophy,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useWallet } from '@/hooks/useWallet';
import { useUnreadMessagesCount } from '@/hooks/useUnreadMessagesCount';
import { getHomeUrl, isUserAuthenticated } from '@/utils/homeUrl';
import { getEquippedLoadout } from '@/utils/userStateSource';
import { sanitizeStudentDisplayName } from '@/utils/privacy';
import { prefetchTabRouteAndData } from '@/lib/routePrefetch';
import {
  markNavTapStart,
  setOptimisticNavTab,
  useNavStore,
} from '@/lib/navStore';
import { perfMarkStart } from '@/lib/perfMetrics';
import {
  buildStudentNavItems,
  resolveActiveStudentNavId,
  type StudentNavItemConfig,
  type StudentNavItemId,
} from '@/config/studentNav';
import {
  getCachedPublicProfile,
  subscribePublicProfile,
  type PublicUserProfile,
} from '@/services/publicProfileService';
import { resolveCosmeticItemId } from '@/components/ui/BoardlyAvatar';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { PlanBadge } from '@/components/layout/PlanBadge';

function renderStudentNavIcon(id: StudentNavItemId): React.ReactNode {
  switch (id) {
    case 'commons':
      return <Compass size={19} strokeWidth={1.9} />;
    case 'home':
      return <LayoutDashboard size={19} strokeWidth={1.9} />;
    case 'messages':
      return <MessageCircle size={19} strokeWidth={1.9} />;
    case 'ai':
      return <Sparkles size={19} strokeWidth={1.9} />;
    case 'streaks':
      return <Flame size={19} strokeWidth={1.9} />;
    case 'crew':
      return <Users size={19} strokeWidth={1.9} />;
  }
}

function DashboardSidebarComponent() {
  const { user, profileLoading, authStatus } = useAuth();
  const { profile } = useUserProfile();
  const { requireAuth } = useAuthGate();
  const { t } = useLanguage();
  const { equipped } = useWallet();
  const unreadMessagesCount = useUnreadMessagesCount();
  const location = useLocation();
  const navigate = useNavigate();
  const navState = useNavStore();

  const isAuthenticated = isUserAuthenticated(user, profileLoading, authStatus);
  const homeUrl = getHomeUrl(user, profileLoading, authStatus);
  const uid = user?.uid || profile?.uid || '';

  const [livePublicProfile, setLivePublicProfile] = useState<PublicUserProfile | null>(() =>
    uid && uid !== 'anonymous' ? getCachedPublicProfile(uid) : null
  );

  useEffect(() => {
    if (!uid || uid === 'anonymous') {
      setLivePublicProfile(null);
      return;
    }
    const cached = getCachedPublicProfile(uid);
    if (cached) setLivePublicProfile(cached);
    return subscribePublicProfile(uid, (updated) => {
      setLivePublicProfile(updated);
    });
  }, [uid]);

  const navItems = useMemo(
    () => buildStudentNavItems({ isAuthenticated, homeUrl, t, requireAuth }),
    [isAuthenticated, homeUrl, t, requireAuth]
  );

  const activeNavId = useMemo(
    () => resolveActiveStudentNavId(location.pathname, navState.activeTabId),
    [location.pathname, navState.activeTabId]
  );

  const isSettingsActive =
    location.pathname === '/settings' ||
    location.pathname.startsWith('/settings/') ||
    location.pathname === '/dashboard/settings' ||
    location.pathname.startsWith('/dashboard/settings/');

  const isLibraryActive =
    location.pathname === '/material' ||
    location.pathname.startsWith('/dashboard/formulas') ||
    location.pathname.startsWith('/formulas');

  const isLeaderboardActive =
    location.pathname === '/leaderboard' ||
    location.pathname === '/dashboard/leaderboard';

  const isProfileActive =
    location.pathname === '/profile' ||
    location.pathname.startsWith('/profile/') ||
    location.pathname.startsWith('/dashboard/profile');

  const headerLoadout = useMemo(
    () =>
      getEquippedLoadout({
        uid: user?.uid,
        equipped,
        avatar: (profile as Record<string, unknown> | null)?.avatar as string | undefined,
        equippedAvatar: (profile as Record<string, unknown> | null)?.equippedAvatar as
          | string
          | undefined,
        equippedFrame: (profile as Record<string, unknown> | null)?.equippedFrame as
          | string
          | undefined,
        photoURL: profile?.photoURL || user?.photoURL,
      }),
    [user?.uid, user?.photoURL, equipped, profile]
  );

  const resolvedEquippedAvatarId = useMemo(() => {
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

  const resolvedFrameId = useMemo(() => {
    const frameCand =
      livePublicProfile?.equipped?.frame ??
      livePublicProfile?.equippedFrame ??
      headerLoadout.frame ??
      null;
    return resolveCosmeticItemId(frameCand, 'frame');
  }, [headerLoadout.frame, livePublicProfile]);

  const { displayName, handleLabel, avatarInitial } = useMemo(() => {
    const raw = (
      profile?.display_name ||
      profile?.displayName ||
      profile?.realName ||
      profile?.name ||
      user?.displayName ||
      ''
    ).trim();
    const cleaned =
      raw && raw.toLowerCase() !== 'student'
        ? sanitizeStudentDisplayName(raw, profile?.shortId || user?.uid)
        : profile?.username
        ? profile.username
        : isAuthenticated
        ? 'Student'
        : 'Sign in';
    const handle = profile?.username
      ? `@${profile.username}`
      : isAuthenticated
      ? 'View profile'
      : 'Boardly account';
    const src = (cleaned || user?.email || 'B').replace(/^@/, '').trim();
    return {
      displayName: cleaned,
      handleLabel: handle,
      avatarInitial: (src[0] || 'B').toUpperCase(),
    };
  }, [profile, user?.displayName, user?.email, user?.uid, isAuthenticated]);

  const handleSelectNavItem = useCallback(
    (item: StudentNavItemConfig) => {
      if (item.onClick) {
        item.onClick();
        return;
      }
      if (!item.to) return;
      if (item.navStoreId) {
        setOptimisticNavTab(item.navStoreId, item.to);
        markNavTapStart(item.navStoreId, item.to);
      }
      perfMarkStart('tab_switch');
      if (location.pathname !== item.to) {
        navigate(item.to);
      }
    },
    [location.pathname, navigate]
  );

  const handleOpenSettings = useCallback(() => {
    if (!isAuthenticated) {
      requireAuth(t('nav.settings'));
      return;
    }
    setOptimisticNavTab('menu', '/settings');
    markNavTapStart('menu', '/settings');
    navigate('/settings');
  }, [isAuthenticated, navigate, requireAuth, t]);

  const handleOpenProfile = useCallback(() => {
    if (isAuthenticated || authStatus === 'loading') {
      navigate('/profile');
    } else {
      navigate('/login');
    }
  }, [authStatus, isAuthenticated, navigate]);

  const formattedUnread = unreadMessagesCount > 99 ? '99+' : String(unreadMessagesCount);

  return (
    <aside
      className="bds-sidebar"
      aria-label="Primary navigation"
      data-desktop-sidebar="true"
    >
      <div className="bds-brand-row">
        <Link
          to={isAuthenticated ? '/dashboard' : homeUrl}
          className="bds-brand-wordmark"
          aria-label="Boardly Dashboard"
        >
          Boardly
        </Link>
        <PlanBadge />
      </div>

      <nav className="bds-nav" aria-label="Student Dashboard Navigation">
        {navItems.map((item) => {
          const isActive = activeNavId === item.id;
          const isMessages = item.id === 'messages';
          return (
            <button
              key={item.id}
              type="button"
              data-sidebar-nav={item.id}
              aria-current={isActive ? 'page' : undefined}
              onMouseEnter={() => prefetchTabRouteAndData(item.prefetchKey, user?.uid)}
              onFocus={() => prefetchTabRouteAndData(item.prefetchKey, user?.uid)}
              onClick={() => handleSelectNavItem(item)}
              className={`bds-nav-item${isActive ? ' is-active' : ''}`}
            >
              <span className="bds-nav-icon" aria-hidden="true">
                {renderStudentNavIcon(item.id)}
              </span>
              <span className="bds-nav-label">{item.label}</span>
              {isMessages && unreadMessagesCount > 0 && (
                <span className="bds-nav-badge" aria-label={`${unreadMessagesCount} unread`}>
                  {formattedUnread}
                </span>
              )}
            </button>
          );
        })}

        <div className="bds-nav-divider" aria-hidden="true" />

        <button
          type="button"
          aria-current={isLibraryActive ? 'page' : undefined}
          onClick={() => navigate(isAuthenticated ? '/dashboard/formulas' : '/formulas')}
          className={`bds-nav-item${isLibraryActive ? ' is-active' : ''}`}
        >
          <span className="bds-nav-icon" aria-hidden="true">
            <BookOpen size={19} strokeWidth={1.9} />
          </span>
          <span className="bds-nav-label">Formula Vault</span>
        </button>

        <button
          type="button"
          aria-current={isLeaderboardActive ? 'page' : undefined}
          onClick={() => navigate(isAuthenticated ? '/dashboard/leaderboard' : '/leaderboard')}
          className={`bds-nav-item${isLeaderboardActive ? ' is-active' : ''}`}
        >
          <span className="bds-nav-icon" aria-hidden="true">
            <Trophy size={19} strokeWidth={1.9} />
          </span>
          <span className="bds-nav-label">Leaderboard</span>
        </button>

        <button
          type="button"
          data-sidebar-nav="settings"
          aria-current={isSettingsActive ? 'page' : undefined}
          onMouseEnter={() => prefetchTabRouteAndData('menu', user?.uid)}
          onClick={handleOpenSettings}
          className={`bds-nav-item${isSettingsActive ? ' is-active' : ''}`}
        >
          <span className="bds-nav-icon" aria-hidden="true">
            <Settings size={19} strokeWidth={1.9} />
          </span>
          <span className="bds-nav-label">{t('nav.settings') || 'Settings'}</span>
        </button>
      </nav>

      <div className="bds-footer">
        <button
          type="button"
          onClick={handleOpenProfile}
          onMouseEnter={() => prefetchTabRouteAndData('profile', user?.uid)}
          aria-current={isProfileActive ? 'page' : undefined}
          className={`bds-profile-btn${isProfileActive ? ' is-active' : ''}`}
        >
          <span className={`bds-profile-av${resolvedEquippedAvatarId || headerLoadout.photoURL ? ' is-equipped' : ''}`}>
            <UserAvatar
              user={{
                uid: uid || undefined,
                displayName,
                equippedAvatar: resolvedEquippedAvatarId,
                avatarUrl: headerLoadout.photoURL,
                frame: resolvedFrameId,
              }}
              preferExplicitProps
              fallbackInitials={avatarInitial}
              size={36}
            />
          </span>
          <span className="bds-profile-meta">
            <strong className="bds-profile-name">{displayName}</strong>
            <span className="bds-profile-handle">{handleLabel}</span>
          </span>
        </button>
      </div>
    </aside>
  );
}

export const DashboardSidebar = memo(DashboardSidebarComponent);
export default DashboardSidebar;

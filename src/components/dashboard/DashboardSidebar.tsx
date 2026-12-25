import { AiMentorIcon } from '@/components/ai/AiMentorIcon';
import { Logo } from '@/components/ui/Logo';
import React, { useCallback, useEffect, useMemo, useState, memo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Calculator,
  Compass,
  LayoutDashboard,
  Flame,
  Settings,
  BookOpen,
  Trophy, Layers,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { getHomeUrl, isUserAuthenticated } from '@/utils/homeUrl';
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
  resolveActiveStudentSidebarId,
  type StudentNavItemConfig,
  type StudentNavItemId,
} from '@/config/studentNav';
import {
  getCachedPublicProfile,
  subscribePublicProfile,
  type PublicUserProfile,
} from '@/services/publicProfileService';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { PlanBadge, PlanBadgeSkeleton } from '@/components/layout/PlanBadge';
import { UserBadges } from '@/components/ui/UserBadges';

function renderStudentNavIcon(id: StudentNavItemId): React.ReactNode {
  switch (id) {
    case 'commons':
      return <Compass size={19} strokeWidth={1.9} />;
    case 'home':
      return <LayoutDashboard size={19} strokeWidth={1.9} />;
    case 'ai':
      return <AiMentorIcon size={21} />;
    case 'aggregate':
      return <Calculator size={19} strokeWidth={1.8} />;
    case 'streaks':
      return <Flame size={19} strokeWidth={1.9} />;
  }
}

function DashboardSidebarComponent() {
  const { user, profileLoading, authStatus, isGuest } = useAuth();
  const { profile } = useUserProfile();
  const { badgeState, badgePlanTier, badgeIsAdmin, badgeIsExaminer } = useEffectivePlan();
  const { requireAuth } = useAuthGate();
  const { t } = useLanguage();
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

  const activeNavId = resolveActiveStudentSidebarId(location.pathname, navState.activeTabId);
  const isLibraryActive = activeNavId === 'library';
  const isLeaderboardActive = activeNavId === 'leaderboard';
  const isSettingsActive = activeNavId === 'settings';
  const isProfileActive = activeNavId === 'profile';

  const resolvedPhotoUrl =
    livePublicProfile?.avatarUrl ||
    livePublicProfile?.photoURL ||
    profile?.avatarUrl ||
    profile?.photoURL ||
    null;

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
        setOptimisticNavTab(item.navStoreId, false);
        markNavTapStart(item.navStoreId);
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
      requireAuth(t('nav.settings'), undefined, '/settings');
      return;
    }
    setOptimisticNavTab('menu', false);
    markNavTapStart('menu');
    navigate('/settings');
  }, [isAuthenticated, navigate, requireAuth, t]);

  const handleOpenProfile = useCallback(() => {
    if (isAuthenticated || authStatus === 'loading') {
      navigate('/profile');
    } else {
      navigate('/login?redirect=%2Fprofile');
    }
  }, [authStatus, isAuthenticated, navigate]);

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
            <Logo compact height={25} aria-hidden="true" />
          </Link>
        <PlanBadge compact showExaminerBadge />
      </div>

      <nav className="bds-nav" aria-label="Student Dashboard Navigation">
        {navItems.map((item) => {
          const isActive = activeNavId === item.id;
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
            </button>
          );
        })}

        <div className="bds-nav-divider" aria-hidden="true" />

        <Link to="/dashboard/topic-mastery" aria-current={location.pathname==='/dashboard/topic-mastery'?'page':undefined}
          className={`bds-nav-item${location.pathname==='/dashboard/topic-mastery'?' is-active':''}`}>
          <span className="bds-nav-icon"><Layers size={19} strokeWidth={1.9}/></span>
          <span className="bds-nav-label">Topic Mastery</span>
        </Link>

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
          <span className={`bds-profile-av${resolvedPhotoUrl ? ' is-equipped' : ''}`}>
            <UserAvatar
              isSelf={isAuthenticated || authStatus === 'loading'}
              user={{
                uid: uid || undefined,
                displayName,
                avatarUrl: resolvedPhotoUrl,
              }}
              fallbackInitials={avatarInitial}
              size={36}
            />
          </span>
          <span className="bds-profile-meta">
            <span className="inline-flex items-center gap-1 min-w-0">
              <strong className="bds-profile-name truncate">{displayName}</strong>
              {isAuthenticated && !isGuest && (
                badgeState === 'loading' ? (
                  <PlanBadgeSkeleton compact size={14} />
                ) : (
                  <UserBadges
                    preferExplicitProps
                    planTier={badgePlanTier}
                    isAdmin={badgeIsAdmin}
                    isExaminer={badgeIsExaminer}
                    size={14}
                  />
                )
              )}
            </span>
            <span className="bds-profile-handle">{handleLabel}</span>
          </span>
        </button>
      </div>
    </aside>
  );
}

export const DashboardSidebar = memo(DashboardSidebarComponent);
export default DashboardSidebar;

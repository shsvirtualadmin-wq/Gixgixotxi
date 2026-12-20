import { isStudentProfileRoute } from '@/config/studentNav';
import { DashboardAiMentorIconScope } from '@/components/ai/AiMentorIcon';
import { isUserAuthenticated } from '@/utils/homeUrl';
import React, { useCallback, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { BackgroundCanvas } from '../BackgroundCanvas';
import { RouteMotionMarker } from './RouteMotion';
import { VerificationBanner } from '../auth/VerificationBanner';
import { LegalUpdateNoticeBanner } from '../auth/LegalUpdateNoticeBanner';
import { hasPageHeader } from './pageHeader';
import { AppHeader } from './AppHeader';
import { DashboardBottomNav } from '../dashboard/DashboardBottomNav';
import { DashboardSidebar } from '../dashboard/DashboardSidebar';
import { PageRouteBoundary } from './PageRouteBoundary';
import { SafeComponentBoundary } from '@/components/ui/SafeComponentBoundary';
import { useNavStore } from '@/lib/navStore';
import { safetyCleanupScrollLocks } from '@/utils/scrollLock';
import { AdSlot } from '@/components/AdSlot';
import { isAdBlockedRoute } from '@/config/ads';
import { useShowAds } from '@/hooks/useShowAds';
import { useAdsConfig } from '@/services/adsConfigService';

interface AppLayoutProps {
  children?: React.ReactNode;
}

/**
 * AppLayout:
 * The unified signed-in application shell for all signed-in pages:
 * Commons, Dashboard, Notifications, Messages, Streak, Friends, Rewards, Store,
 * Leaderboard, Mock Tests, Profile, Settings (/settings/...), Menu, Cockpit, Crew, Captain.
 * Includes the shared app header (AppHeader), the bottom nav (where applicable), and NO footer.
 */
export function AppLayout({ children }: AppLayoutProps) {
  const { user, profileLoading, authStatus, isGuest } = useAuth();
  const isAuthenticated = isUserAuthenticated(user, profileLoading, authStatus);
  const location = useLocation();
  const pathname = location.pathname;
  const { isMenuOpen } = useNavStore();
  const setMainRef = useCallback((node: HTMLElement | null) => {
    node?.toggleAttribute('inert', isMenuOpen);
  }, [isMenuOpen]);
  const { showAds } = useShowAds();
  const { config: adsConfig } = useAdsConfig();

  useEffect(() => {
    safetyCleanupScrollLocks();
    const rafId = window.requestAnimationFrame(() => safetyCleanupScrollLocks());
    return () => window.cancelAnimationFrame(rafId);
  }, [pathname]);

  const isProfileRoute = isStudentProfileRoute(pathname);
  const isSettingsRoute =
    pathname.startsWith('/settings') ||
    pathname.startsWith('/dashboard/settings') ||
    pathname === '/dashboard/plan' ||
    pathname === '/dashboard/plans' ||
    pathname === '/plans' ||
    pathname === '/plan' ||
    pathname === '/wallet' ||
    pathname === '/checkout';
  const isCommonsFeedRoute =
    pathname === '/commons' ||
    pathname.startsWith('/commons/') ||
    pathname.startsWith('/dashboard/commons') ||
    pathname === '/saved' ||
    pathname === '/guidelines' ||
    pathname === '/search';
  const isAiRoute =
    pathname === '/dashboard/ai' || pathname.startsWith('/dashboard/ai/');
  const searchParams = new URLSearchParams(location.search);

  const hideTopBar = isProfileRoute || isSettingsRoute || hasPageHeader(pathname);

  const showTopBar = !hideTopBar;

  const isFullBleedMain =
    isSettingsRoute || isCommonsFeedRoute || pathname === '/rewards';

  const hasDockedBottomNav = !isProfileRoute && !isSettingsRoute && !isAiRoute;

  const isAdsDebugMode = searchParams.get('adsdebug') === '1';
  const canShowDesktopSidebar =
    !isSettingsRoute &&
    !isProfileRoute &&
    !isAiRoute &&
    !isAdBlockedRoute(pathname) &&
    ((showAds && adsConfig.adsEnabled && Boolean(adsConfig.slots.sidebar_desktop?.enabled)) ||
      isAdsDebugMode);

  const mainElement = (
    <main
      data-boardly-motion-route
      ref={setMainRef}
      aria-hidden={isMenuOpen ? 'true' : undefined}
      className={`flex-1 w-full min-w-0 box-border overflow-x-clip mx-auto flex flex-col transition-all duration-200 ${
        isMenuOpen ? 'pointer-events-none invisible select-none' : ''
      } ${
        isSettingsRoute
          ? 'max-w-none p-0'
          : isFullBleedMain
          ? 'max-w-none px-0 pt-0 dashboard-main-scroll'
          : isProfileRoute
          ? 'max-w-[1400px] px-0 sm:px-4 md:px-6 pt-0 sm:pt-4 dashboard-main-scroll'
          : showTopBar
          ? 'max-w-[1400px] px-3.5 sm:px-6 lg:px-8 pt-0 dashboard-main-scroll'
          : 'max-w-[1400px] px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-6 dashboard-main-scroll'
      }`}
    >
      <PageRouteBoundary>
        {children ?? <Outlet />}
        <RouteMotionMarker />
      </PageRouteBoundary>
    </main>
  );

  const showDesktopNavSidebar = true;

  return (
    <DashboardAiMentorIconScope enabled={isAuthenticated && !isGuest}>
    <div
      data-student-shell="true"
      data-study-ui="true"
      data-student-nav-layout={hasDockedBottomNav ? 'docked' : 'standard'}
      className={`relative min-h-[100dvh] overflow-x-clip flex flex-col lg:flex-row antialiased ${
        isSettingsRoute
          ? 'bg-[var(--menu-bg)] text-[var(--menu-text)]'
          : pathname === '/rewards'
          ? 'bg-[var(--rw-bg)] text-[var(--rw-text)]'
          : 'bg-[var(--bg)] text-[var(--text)]'
      }`}
    >
      <BackgroundCanvas />

      {showDesktopNavSidebar && (
        <SafeComponentBoundary name="DashboardSidebar" resetKey={pathname}>
          <DashboardSidebar />
        </SafeComponentBoundary>
      )}

      <div
        className={
          hasDockedBottomNav
            ? 'student-scroll-viewport flex-1 min-w-0 w-full flex flex-col'
            : 'flex-1 min-w-0 w-full flex flex-col'
        }
      >
        {showTopBar && (
          <SafeComponentBoundary name="AppHeader" resetKey={pathname}>
            <AppHeader />
          </SafeComponentBoundary>
        )}
        {!isGuest && (
          <SafeComponentBoundary name="VerificationBanner" resetKey={pathname}>
            <VerificationBanner />
          </SafeComponentBoundary>
        )}
        {!isGuest && (
          <SafeComponentBoundary name="LegalUpdateNoticeBanner" resetKey={pathname}>
            <LegalUpdateNoticeBanner />
          </SafeComponentBoundary>
        )}
        <div className={canShowDesktopSidebar
          ? 'w-full max-w-[1440px] mx-auto flex-1 flex items-start justify-center lg:gap-6 min-w-0'
          : 'contents'}>
          {mainElement}
          {canShowDesktopSidebar && (
            <aside
              aria-label="Sponsored sidebar"
              className="hidden lg:block w-[290px] xl:w-[300px] shrink-0 pt-3 pr-4 xl:pr-6 pb-8"
            >
              <div className="sticky top-20">
                <AdSlot slotId="sidebar_desktop" compact />
              </div>
            </aside>
          )}
        </div>
      </div>

      <SafeComponentBoundary name="DashboardBottomNav" resetKey={pathname}>
        <DashboardBottomNav />
      </SafeComponentBoundary>
    </div>
    </DashboardAiMentorIconScope>
  );
}

export default AppLayout;

import { useOutlet, useLocation, Navigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { dashboardArenaQuery } from './home/dashboardArenaQuery';
import { DashboardRouteBoundary } from './DashboardRouteBoundary';
import { useAuth } from '@/contexts/AuthContext';
import { isUserAuthenticated } from '@/utils/homeUrl';
import { VerificationBanner } from '@/components/auth/VerificationBanner';
import { LegalUpdateNoticeBanner } from '@/components/auth/LegalUpdateNoticeBanner';
import { PracticeEmailConsent } from './PracticeEmailConsent';
import { AppHeader } from '@/components/layout/AppHeader';
import { DashboardBottomNav } from './DashboardBottomNav';
import { DashboardSidebar } from './DashboardSidebar';
import { DashboardRightRail } from './DashboardRightRail';
import { DashboardErrorBoundary } from './DashboardErrorBoundary';
import { SafeComponentBoundary } from '@/components/ui/SafeComponentBoundary';
import { PageMeta } from '@/components/ui/PageMeta';
import { BoardlyLoader } from '@/components/ui/BoardlyLoader';
import { scheduleIdleTabPrefetch, warmStudentRoute } from '@/lib/routePrefetch';
import { perfMarkEnd } from '@/lib/perfMetrics';
import React, { Suspense, useEffect, useState } from 'react';
import { ensureWelcomeNotificationForUser } from '@/services/notificationService';
import { safetyCleanupScrollLocks } from '@/utils/scrollLock';
import { UserPlus, X } from 'lucide-react';
import {
  buildFullPath,
  buildLoginRedirectUrl,
  evaluateDashboardRouteAccess,
  getPublicDashboardDestination,
  persistPostLoginRedirect,
} from '@/utils/routeGuards';
import { AdSlot } from '@/components/AdSlot';
import { isAdBlockedRoute } from '@/config/ads';
import { useShowAds } from '@/hooks/useShowAds';
import { useAdsConfig } from '@/services/adsConfigService';
import { RouteMotionMarker } from '../layout/RouteMotion';
import { DashboardAiMentorIconScope } from '@/components/ai/AiMentorIcon';

const GuestUpgradeModal = React.lazy(() =>
  import('@/components/auth/GuestUpgradeModal').then((m) => ({ default: m.GuestUpgradeModal }))
);

function SingleSuspenseOutlet() {
  const currentOutlet = useOutlet();
  return <DashboardRouteBoundary>{currentOutlet}<RouteMotionMarker /></DashboardRouteBoundary>;
}

export function DashboardShell() {
  const {
    user,
    profile,
    isGuest,
    profileLoading,
    authStatus,
    isSessionVerified,
    otpVerificationState,
    isSigningOut,
  } = useAuth();
  const location = useLocation();
  const queryClient = useQueryClient();
  const isAuthenticated = isUserAuthenticated(user, profileLoading, authStatus);
  const { showAds } = useShowAds();
  const { config: adsConfig } = useAdsConfig();
  const [guestNoteDismissed, setGuestNoteDismissed] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);

  // Safety cleanup on dashboard mount & route change to clear any leftover scroll lock and finish tab timing
  useEffect(() => {
    safetyCleanupScrollLocks();
    const rafId = window.requestAnimationFrame(() => safetyCleanupScrollLocks());
    perfMarkEnd('tab_switch', { path: location.pathname });
    perfMarkEnd('login_to_dashboard', { path: location.pathname });
    return () => window.cancelAnimationFrame(rafId);
  }, [location.pathname]);

  const isProfileRoute =
    location.pathname === '/profile' ||
    location.pathname.startsWith('/profile/') ||
    location.pathname.startsWith('/dashboard/profile');
  const isSettingsRoute =
    location.pathname === '/settings' ||
    location.pathname.startsWith('/settings/') ||
    location.pathname === '/dashboard/settings' ||
    location.pathname.startsWith('/dashboard/settings/') ||
    location.pathname === '/dashboard/plan' ||
    location.pathname === '/dashboard/plans' ||
    location.pathname === '/plans' ||
    location.pathname === '/plan' ||
    location.pathname === '/wallet' ||
    location.pathname === '/checkout';
  const isCommonsRoute =
    location.pathname.startsWith('/dashboard/commons') ||
    location.pathname.startsWith('/commons') ||
    location.pathname === '/saved';
  const isAiRoute =
    location.pathname === '/dashboard/ai' || location.pathname.startsWith('/dashboard/ai/');
  const searchParams = new URLSearchParams(location.search);
  const isStreakRoute =
    location.pathname === '/dashboard/streak' ||
    location.pathname === '/dashboard/streaks';
  const isOverviewRoute =
    location.pathname === '/dashboard' ||
    location.pathname === '/dashboard/' ||
    location.pathname === '/menu' ||
    location.pathname === '/dashboard/menu';
  useEffect(() => {
    if (isOverviewRoute && isAuthenticated) void queryClient.prefetchQuery(dashboardArenaQuery);
  }, [isOverviewRoute, isAuthenticated, queryClient]);
  const isNotificationsRoute =
    location.pathname === '/dashboard/notifications' ||
    location.pathname === '/notifications';
  const isCaptainRoute =
    location.pathname === '/dashboard/captain' ||
    location.pathname.startsWith('/dashboard/captain/') ||
    location.pathname === '/dashboard/ambassador' ||
    location.pathname.startsWith('/dashboard/ambassador/');
  const hideBottomNavSpace = isSettingsRoute || (isAiRoute && !isGuest);
  const isAdsDebugMode = searchParams.get('adsdebug') === '1';
  const canShowDesktopSidebar =
    !isSettingsRoute &&
    !isProfileRoute &&
    !isAiRoute &&
    !isCaptainRoute &&
    !isAdBlockedRoute(location.pathname) &&
    ((showAds && adsConfig.adsEnabled && Boolean(adsConfig.slots.sidebar_desktop?.enabled)) ||
      isAdsDebugMode);

  useEffect(() => {
    if (user?.uid && isSessionVerified && !isGuest) {
      void ensureWelcomeNotificationForUser(user.uid);
    }
  }, [user?.uid, isSessionVerified, isGuest]);

  // Warm only desktop route bundles; cancel queued work when leaving the shell.
  useEffect(() => scheduleIdleTabPrefetch(), []);
  // The private profile's parent is the dashboard. Warm only its code.
  useEffect(() => {
    if (location.pathname !== '/profile') return;
    const net = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (!net?.saveData && !/2g|3g/.test(net?.effectiveType ?? '')) warmStudentRoute('home');
  }, [location.pathname]);

  const signingOutNow =
    isSigningOut ||
    (typeof window !== 'undefined' && Boolean((window as any).__boardlySigningOut));

  const publicEquivalent = getPublicDashboardDestination(location.pathname, location.search);
  const routeDecision = evaluateDashboardRouteAccess({
    authStatus,
    isAuthenticated,
    profileLoading,
    hasUser: Boolean(user),
    isGuest,
    otpStatus: otpVerificationState.status,
    otpPurpose: otpVerificationState.purpose,
    isSessionVerified,
    isSigningOut: signingOutNow,
    publicEquivalent,
  });

  useEffect(() => {
    if (signingOutNow) {
      return;
    }
    if (
      routeDecision.action === 'redirect_login' ||
      routeDecision.action === 'redirect_verify_email'
    ) {
      const target = buildFullPath(location.pathname, location.search, location.hash);
      persistPostLoginRedirect(target);
    }
  }, [
    signingOutNow,
    routeDecision.action,
    location.pathname,
    location.search,
    location.hash,
  ]);

  // Route guard: Logged-out users visiting protected routes are redirected to login with exact return URL
  // Exception: /dashboard/streak(s) renders its own dedicated "Log in to start your streak" screen.
  if (!isStreakRoute) {
    if (routeDecision.action === 'redirect_login_clean') {
      return <Navigate to="/login" replace />;
    }
    if (routeDecision.action === 'redirect_public') {
      return <Navigate to={`${routeDecision.target}${location.search}${location.hash}`} replace />;
    }
    if (routeDecision.action === 'redirect_login' || routeDecision.action === 'redirect_verify_email') {
      const target = buildFullPath(location.pathname, location.search, location.hash);
      persistPostLoginRedirect(target);
      const dest =
        routeDecision.action === 'redirect_verify_email'
          ? `/verify-email?redirect=${encodeURIComponent(target)}`
          : buildLoginRedirectUrl(location.pathname, location.search, location.hash);
      return <Navigate to={dest} replace />;
    }
  }

  if (routeDecision.action === 'loading' && !isAuthenticated) {
    return (
      <div className="min-h-[100dvh] flex flex-col antialiased overflow-x-clip bg-[var(--bg)] text-[var(--text)]">
        <PageMeta
          title="Student Cockpit — Boardly"
          description="Private Boardly student dashboard and practice cockpit."
          noindex={true}
        />
        <BoardlyLoader variant="page" />
      </div>
    );
  }

  const showTopBar = !isProfileRoute && !isSettingsRoute;
  const hasDockedBottomNav = !isSettingsRoute && !hideBottomNavSpace;

  const guestNoticeBanner = isGuest && !guestNoteDismissed && (
    <div className="max-w-[1400px] w-full mx-auto px-3.5 sm:px-6 lg:px-8 pt-2 shrink-0">
      <div className="px-3.5 py-2 rounded-2xl bg-[var(--card)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
        <span>
          Signed in as guest (<strong className="text-[var(--text)] font-semibold">@{profile?.username || user?.displayName || 'guest'}</strong>). Clearing browser data means you cannot return unless you upgrade.
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setUpgradeModalOpen(true)}
            className="px-2.5 py-1 rounded-full bg-[var(--accent)] text-white font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer hover:opacity-90 transition-opacity"
          >
            <UserPlus size={12} />
            <span>Create account</span>
          </button>
          <button
            type="button"
            onClick={() => setGuestNoteDismissed(true)}
            className="p-1 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            aria-label="Dismiss guest notice"
          >
            <span className="boardly-close-word" aria-hidden="true">Hide</span>
          </button>
        </div>
      </div>
    </div>
  );

  const mainElement = (
    <main
      data-boardly-motion-route
      className={`flex-1 w-full min-w-0 box-border overflow-x-clip mx-auto flex flex-col ${
        isSettingsRoute ||
        isCommonsRoute ||
        isStreakRoute ||
        isOverviewRoute ||
        isNotificationsRoute
          ? 'max-w-none p-0'
          : isProfileRoute
          ? 'max-w-none px-0 pt-0'
          : showTopBar
          ? 'max-w-[1400px] px-3.5 sm:px-6 lg:px-8 pt-2'
          : 'max-w-[1400px] px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-6'
      } ${hideBottomNavSpace ? '' : 'dashboard-main-scroll'}`}
    >
      <DashboardErrorBoundary fallbackTitle="Cockpit Section Error">
        {isOverviewRoute && isSessionVerified && !isGuest && user?.email && !user.isAnonymous && (
          <PracticeEmailConsent key={user.uid} uid={user.uid} />
        )}
        <SingleSuspenseOutlet />
      </DashboardErrorBoundary>
    </main>
  );

  const showDesktopNavSidebar = true;
  const showDesktopRightRail =
    !canShowDesktopSidebar && isOverviewRoute && isAuthenticated;

  // Keep signed-in shell, route content/cache, and bottom nav mounted cleanly while verification settles
  return (
    <DashboardAiMentorIconScope enabled={isAuthenticated && !isGuest}>
    <div
      data-study-ui="true"
      data-boardly-dashboard-motion={authStatus === 'authenticated' && !isGuest ? 'true' : undefined}
      data-student-nav-layout={hasDockedBottomNav ? 'docked' : 'standard'}
      className="min-h-[100dvh] overflow-x-clip flex flex-col lg:flex-row antialiased bg-[var(--bg)] text-[var(--text)]"
    >
      <PageMeta
        title="Student Cockpit — Boardly"
        description="Private Boardly student dashboard and practice cockpit."
        noindex={true}
      />

      {showDesktopNavSidebar && (
        <SafeComponentBoundary name="DashboardSidebar" resetKey={location.pathname}>
          <DashboardSidebar />
        </SafeComponentBoundary>
      )}

      <div
        className={`${
          hasDockedBottomNav
            ? 'student-scroll-viewport flex-1 min-w-0 w-full flex flex-col'
            : 'flex-1 min-w-0 w-full flex flex-col'
        }`}
      >
        {showTopBar && (
          <SafeComponentBoundary name="AppHeader" resetKey={location.pathname}>
            <AppHeader />
          </SafeComponentBoundary>
        )}
        {!isGuest && (
          <SafeComponentBoundary name="VerificationBanner" resetKey={location.pathname}>
            <VerificationBanner />
          </SafeComponentBoundary>
        )}
        {!isGuest && (
          <SafeComponentBoundary name="LegalUpdateNoticeBanner" resetKey={location.pathname}>
            <LegalUpdateNoticeBanner />
          </SafeComponentBoundary>
        )}
        {guestNoticeBanner}
        {/* Changing rails should not remount the route under the user's finger. */}
        <div className={canShowDesktopSidebar || showDesktopRightRail
          ? `w-full max-w-[1680px] mx-auto flex-1 flex items-start min-w-0 ${canShowDesktopSidebar ? 'justify-center lg:gap-6' : ''}`
          : 'contents'}>
          {mainElement}
          {canShowDesktopSidebar ? (
            <aside
              aria-label="Sponsored sidebar"
              className="hidden lg:block w-[290px] xl:w-[300px] shrink-0 pt-3 pr-4 xl:pr-6 pb-8"
            >
              <div className="sticky top-20">
                <AdSlot slotId="sidebar_desktop" compact />
              </div>
            </aside>
          ) : showDesktopRightRail ? (
            <SafeComponentBoundary name="DashboardRightRail" resetKey={location.pathname}>
              <DashboardRightRail />
            </SafeComponentBoundary>
          ) : null}
        </div>
      </div>

      {/* Unified Student Pill Navigation — visible on mobile/tablet (<1024px), hidden on desktop (>=1024px) and Settings */}
      {!isSettingsRoute && (
        <SafeComponentBoundary name="DashboardBottomNav" resetKey={location.pathname}>
          <DashboardBottomNav withinDashboard />
        </SafeComponentBoundary>
      )}

      {upgradeModalOpen && (
        <Suspense fallback={null}>
          <GuestUpgradeModal
            isOpen={upgradeModalOpen}
            onClose={() => setUpgradeModalOpen(false)}
          />
        </Suspense>
      )}
    </div>
    </DashboardAiMentorIconScope>
  );
}

export default DashboardShell;

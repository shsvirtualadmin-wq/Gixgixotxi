
import { useBoardlyMotion } from './hooks/useBoardlyMotion';
import { Routes, Route } from 'react-router-dom';
import { lazy, Suspense, useEffect } from 'react';
import { AuthProvider } from './contexts/AuthContext';
import { LanguageProvider } from './contexts/LanguageContext';
import { ProfileModalProvider, ProfileModalHost } from './contexts/ProfileModalContext';
import { useReferralCapture } from './hooks/useReferral';
import { PublicLayout } from './components/layout/PublicLayout';
import { StandaloneRouteMotion } from './components/layout/RouteMotion';
import { DirectLink, PrivateAttemptEntry } from './components/layout/DirectLink';
import { DashboardErrorBoundary } from './components/dashboard/DashboardErrorBoundary';
import { DashboardShell } from './components/dashboard/DashboardShell';
import { AdminGuard } from './components/admin/AdminGuard';
import { AdminNavigationStatus } from './components/admin/AdminNavigationStatus';
import { RouteOpeningStatus } from './components/layout/RouteOpeningStatus';
import { SafeComponentBoundary } from './components/ui/SafeComponentBoundary';
import {
  clearChunkReloadGuard,
  isChunkLoadError,
  performCacheBustingReload,
} from './utils/chunkRecovery';

const LazyDebugPanel = lazy(() =>
  import('./components/debug/DebugPanel')
    .then((m) => ({ default: m.DebugPanel }))
    .catch(() => ({ default: () => null }))
);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<any>,
  retries = 2
): React.LazyExoticComponent<T> {
  return lazy(() => {
    return new Promise<{ default: T }>((resolve, reject) => {
      const attempt = (remaining: number) => {
        factory()
          .then((mod) => {
            if (!mod || (typeof mod === 'object' && !mod.default && Object.keys(mod).length === 0)) {
              throw new Error('Dynamically imported module resolved to empty or undefined');
            }
            clearChunkReloadGuard();
            if (mod && mod.default) {
              resolve(mod as { default: T });
              return;
            }
            if (mod && typeof mod === 'object') {
              const keys = Object.keys(mod).filter((k) => k !== 'default' && k !== '__esModule');
              const componentKey =
                keys.find((k) => typeof mod[k] === 'function' && k.endsWith('Page')) ||
                keys.find((k) => typeof mod[k] === 'function' && /^[A-Z]/.test(k)) ||
                keys.find((k) => typeof mod[k] === 'function');
              if (componentKey) {
                resolve({ default: mod[componentKey] as T });
                return;
              }
            }
            throw new Error('Dynamically imported module has no valid component export');
          })
          .catch((error) => {
            if (remaining > 0) {
              setTimeout(() => attempt(remaining - 1), 500);
            } else {
              const shouldReloadForChunk =
                isChunkLoadError(error) ||
                error instanceof TypeError ||
                error instanceof SyntaxError;
              if (shouldReloadForChunk && performCacheBustingReload(false)) {
                return;
              }
              reject(error);
            }
          });
      };
      attempt(retries);
    });
  });
}

import { ScrollToTop } from './components/ui/ScrollToTop';
import { WallpaperBackground } from './components/WallpaperBackground';

const AdminLayout = lazyWithRetry(() =>
  import('./components/admin/AdminLayout').then((m) => ({ default: m.AdminLayout }))
);
const RoleGuard = lazyWithRetry(() =>
  import('./components/auth/RoleGuard').then((m) => ({ default: m.RoleGuard }))
);

// Public Marketing, Knowledge & Community routes
const GuidesPage = lazyWithRetry(() => import('./pages/GuidesPage'));
const LandingPage = lazyWithRetry(() => import('./pages/LandingPage'));
const IntroPage = lazyWithRetry(() => import('./pages/IntroPage'));
const AboutPage = lazyWithRetry(() => import('./pages/AboutPage'));
const FeaturesPage = lazyWithRetry(() => import('./pages/FeaturesPage'));
const HowItWorksPage = lazyWithRetry(() => import('./pages/HowItWorksPage'));
const FaqPage = lazyWithRetry(() => import('./pages/FaqPage'));
const ArenaPage = lazyWithRetry(() => import('./pages/ArenaPage'));
const PricingPage = lazyWithRetry(() => import('./pages/PricingPage'));
const NakamaCaptainsPage = lazyWithRetry(() => import('./pages/NakamaCaptainsPage'));
const CaptainPublicProfilePage = lazyWithRetry(() => import('./pages/captain/CaptainPublicProfilePage'));
const GrandLinePage = lazyWithRetry(() => import('./pages/GrandLinePage'));
const GrandLineAboutPage = lazyWithRetry(() => import('./pages/GrandLineAboutPage'));
const GrandLineLeaderboardPage = lazyWithRetry(() => import('./pages/GrandLineLeaderboardPage'));
const GrandLineTestInfoPage = lazyWithRetry(() => import('./pages/GrandLineTestInfoPage'));
const GrandLineTestRunnerPage = lazyWithRetry(() => import('./pages/GrandLineTestRunnerPage'));
const PrivacyPage = lazyWithRetry(() => import('./pages/PrivacyPage'));
const TermsPage = lazyWithRetry(() => import('./pages/TermsPage'));
const ContactPage = lazyWithRetry(() => import('./pages/ContactPage'));
const KobansPage = lazyWithRetry(() => import('./pages/KobansPage'));
const RewardsPage = lazyWithRetry(() => import('./pages/RewardsPage'));
const McqsHubPage = lazyWithRetry(() => import('./pages/mcqs/McqsHubPage'));
const McqSubjectPage = lazyWithRetry(() => import('./pages/mcqs/McqSubjectPage'));
const McqChapterPage = lazyWithRetry(() => import('./pages/mcqs/McqChapterPage'));
const MaterialLibraryPage = lazyWithRetry(() => import('./pages/material/MaterialLibraryPage'));
const MaterialDetailPage = lazyWithRetry(() => import('./pages/material/MaterialDetailPage'));
const MaterialSubjectPage = lazyWithRetry(() => import('./pages/material/MaterialSubjectPage'));
const PublicPostDetailPage = lazyWithRetry(() => import('./pages/commons/PublicPostDetailPage'));
const CommonsSubjectPage = lazyWithRetry(() => import('./pages/commons/CommonsSubjectPage'));
const PublicUserProfilePage = lazyWithRetry(() => import('./pages/profile/PublicUserProfilePage'));
const SearchPage = lazyWithRetry(() => import('./pages/SearchPage'));
const NotFoundPage = lazyWithRetry(() => import('./pages/NotFoundPage'));
const GonePage = lazyWithRetry(() => import('./pages/GonePage'));

// Auth pages
const LoginPage = lazyWithRetry(() => import('./pages/LoginPage'));
const SignupPage = lazyWithRetry(() => import('./pages/SignupPage'));
const ForgotPasswordPage = lazyWithRetry(() => import('./pages/ForgotPasswordPage'));
const VerifyEmailPage = lazyWithRetry(() => import('./pages/VerifyEmailPage'));
const OnboardingPage = lazyWithRetry(() => import('./pages/OnboardingPage'));

// Dashboard (Student Portal)
const OverviewPage = lazyWithRetry(() =>
  import('./pages/dashboard/OverviewPage').then((m) => ({ default: m.OverviewPage }))
);
const PracticePage = lazyWithRetry(() =>
  import('./pages/dashboard/PracticePage').then((m) => ({ default: m.PracticePage }))
);
const ExternalMcqPracticePage = lazyWithRetry(() =>
  import('./pages/dashboard/ExternalMcqPracticePage').then(m => ({default:m.ExternalMcqPracticePage}))
);
const ExternalMcqAdminPage = lazyWithRetry(() =>
  import('./pages/admin/ExternalMcqAdminPage').then(m => ({default:m.ExternalMcqAdminPage}))
);
const TopicMasteryPage = lazyWithRetry(() => import('./pages/dashboard/TopicMasteryPage').then(m => ({ default: m.TopicMasteryPage })));
const ChapterStudyPage = lazyWithRetry(() =>
  import('./pages/dashboard/ChapterStudyPage').then((m) => ({ default: m.ChapterStudyPage }))
);
const PlansBillingPage = lazyWithRetry(() =>
  import('./pages/dashboard/PlansBillingPage').then((m) => ({ default: m.PlansBillingPage }))
);
const ArenaDashboardPage = lazyWithRetry(() =>
  import('./pages/dashboard/ArenaDashboardPage').then((m) => ({ default: m.ArenaDashboardPage }))
);
const NotificationsPage = lazyWithRetry(() =>
  import('./pages/dashboard/NotificationsPage').then((m) => ({ default: m.NotificationsPage }))
);
const StreaksPage = lazyWithRetry(() =>
  import('./pages/dashboard/StreaksPage').then((m) => ({ default: m.StreaksPage }))
);
const SettingsPage = lazyWithRetry(() =>
  import('./pages/dashboard/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const ProfilePage = lazyWithRetry(() =>
  import('./pages/dashboard/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const ResultsListPage = lazyWithRetry(() =>
  import('./pages/dashboard/ResultsListPage').then((m) => ({ default: m.ResultsListPage }))
);
const PlaceholderPage = lazyWithRetry(() =>
  import('./pages/dashboard/PlaceholderPage').then((m) => ({ default: m.PlaceholderPage }))
);

// Test engine
const TestRunnerPage = lazyWithRetry(() =>
  import('./pages/test/TestRunnerPage').then((m) => ({ default: m.TestRunnerPage }))
);
const TestResultPage = lazyWithRetry(() =>
  import('./pages/test/TestResultPage').then((m) => ({ default: m.TestResultPage }))
);

// Boardly Examiner
const AmbassadorDashboardPage = lazyWithRetry(() =>
  import('./pages/dashboard/AmbassadorDashboardPage').then((m) => ({ default: m.AmbassadorDashboardPage }))
);
const CaptainApplyPage = lazyWithRetry(() =>
  import('./pages/captain/CaptainApplyPage').then((m) => ({ default: m.CaptainApplyPage }))
);
const CaptainLeaderboardPage = lazyWithRetry(() =>
  import('./pages/captain/CaptainLeaderboardPage').then((m) => ({ default: m.CaptainLeaderboardPage }))
);

// Super-Admin Portal
const AdminOverviewPage = lazyWithRetry(() =>
  import('./pages/admin/AdminOverviewPage').then((m) => ({ default: m.AdminOverviewPage }))
);
const AdminUsersPage = lazyWithRetry(() =>
  import('./pages/admin/AdminUsersPage').then((m) => ({ default: m.AdminUsersPage }))
);
const AdminPlansPage = lazyWithRetry(() =>
  import('./pages/admin/AdminPlansPage').then((m) => ({ default: m.AdminPlansPage }))
);
const AdminQuestionsPage = lazyWithRetry(() =>
  import('./pages/admin/AdminQuestionsPage').then((m) => ({ default: m.AdminQuestionsPage }))
);
const AdminFormulasPage = lazyWithRetry(() =>
  import('./pages/admin/AdminFormulasPage').then((m) => ({ default: m.AdminFormulasPage }))
);
const AggregateCalculatorPage = lazyWithRetry(() => import('./pages/AggregateCalculatorPage'));
const FormulaVaultPage = lazyWithRetry(() =>
  import('./pages/formulas/FormulaVaultPage').then((m) => ({ default: m.FormulaVaultPage }))
);
const AdminApplicationsPage = lazyWithRetry(() =>
  import('./pages/admin/AdminApplicationsPage').then((m) => ({ default: m.AdminApplicationsPage }))
);
const AdminPaymentsPage = lazyWithRetry(() =>
  import('./pages/admin/AdminPaymentsPage').then((m) => ({ default: m.AdminPaymentsPage }))
);
const AdminCaptainsPage = lazyWithRetry(() =>
  import('./pages/admin/AdminCaptainsPage').then((m) => ({ default: m.AdminCaptainsPage }))
);
const AdminAuditLogsPage = lazyWithRetry(() =>
  import('./pages/admin/AdminAuditLogsPage').then((m) => ({ default: m.AdminAuditLogsPage }))
);
const AdminHealthPage = lazyWithRetry(() =>
  import('./pages/admin/AdminHealthPage').then((m) => ({ default: m.AdminHealthPage }))
);
const AdminKobansPage = lazyWithRetry(() =>
  import('./pages/admin/AdminKobansPage').then((m) => ({ default: m.AdminKobansPage }))
);
const AdminAnnouncementsPage = lazyWithRetry(() =>
  import('./pages/admin/AdminAnnouncementsPage').then((m) => ({ default: m.AdminAnnouncementsPage }))
);
const AdminCommonsPage = lazyWithRetry(() =>
  import('./pages/admin/AdminCommonsPage').then((m) => ({ default: m.AdminCommonsPage }))
);
const AdminAccessRequestsPage = lazyWithRetry(() =>
  import('./pages/admin/AdminAccessRequestsPage').then((m) => ({ default: m.AdminAccessRequestsPage }))
);
const AdminAdsPage = lazyWithRetry(() =>
  import('./pages/admin/AdminAdsPage').then((m) => ({ default: m.AdminAdsPage }))
);
const AiMentorsPage = lazyWithRetry(() =>
  import('./pages/dashboard/AiMentorsPage').then((m) => ({ default: m.AiMentorsPage }))
);
const BookmarksPage = lazyWithRetry(() =>
  import('./pages/dashboard/BookmarksPage').then((m) => ({ default: m.BookmarksPage }))
);

// Boardly Commons
const CommonsFeedPage = lazyWithRetry(() =>
  import('./pages/commons/CommonsFeedPage').then((m) => ({ default: m.CommonsFeedPage }))
);
const CommunityGuidelinesPage = lazyWithRetry(() =>
  import('./pages/commons/CommunityGuidelinesPage').then((m) => ({ default: m.CommunityGuidelinesPage }))
);
const CommonsAboutPage = lazyWithRetry(() =>
  import('./pages/commons/CommonsAboutPage').then((m) => ({ default: m.CommonsAboutPage }))
);
const ZenryuDevPreviewPage = lazyWithRetry(() =>
  import('./components/dashboard/DragonCompanion').then((m) => ({ default: m.ZenryuDevPreviewPage }))
);

import { BoardlySuspenseBoundary } from './components/ui/BoardlyLoader';
import { AuthGateProvider } from './contexts/AuthGateContext';
import { KobanStyleProvider } from './contexts/KobanStyleContext';
import { ThemeContext, useThemeController } from './hooks/useTheme';
import { useEffectivePlan as useThemePlan } from './hooks/useEffectivePlan';
import { useAuth as useThemeAccount } from './contexts/AuthContext';
import './studentLight.css';
import { useBoardlyUIMode } from './utils/uiMode';
import { useParentNavigationGuard } from './utils/navigationParentMap';
import { useScrollChromeVisibility } from './hooks/useScrollChromeVisibility';

const NoStudyAlerts = () => null;
// Reminders are optional. A stale bundle or blocked download must not unmount the whole app.
const StudyAlerts = lazy(async () => {
  try {
    const mod = await import('./components/settings/customize/StudyAlerts');
    return { default: mod?.StudyAlerts ?? NoStudyAlerts };
  } catch {
    return { default: NoStudyAlerts };
  }
});

function StudentTheme() {
  const { user, isGuest } = useThemeAccount();
  const plan = useThemePlan();
  const theme = useThemeController(Boolean(user && !isGuest && plan.status === 'ready' && plan.isMax));
  return (
    <ThemeContext.Provider value={theme}>
      <AppInner />
      {user?.uid && (
        <SafeComponentBoundary name="Study alerts" key={user.uid}>
          <Suspense fallback={null}>
            <StudyAlerts uid={user.uid} guest={!!isGuest} />
          </Suspense>
        </SafeComponentBoundary>
      )}
    </ThemeContext.Provider>
  );
}

// Start only the requested route chunk, without mounting the page or fetching user data.
const publicRouteChunks = new Map<string, () => Promise<unknown>>([
  ['/', () => import('./pages/LandingPage')],
  ['/login', () => import('./pages/LoginPage')],
  ['/signup', () => import('./pages/SignupPage')],
  ['/forgot-password', () => import('./pages/ForgotPasswordPage')],
  ['/mcqs', () => import('./pages/mcqs/McqsHubPage')],
  ['/pricing', () => import('./pages/PricingPage')],
  ['/grand-line', () => import('./pages/GrandLinePage')],
  ['/kobans', () => import('./pages/KobansPage')],
  ['/commons', () => import('./pages/commons/CommonsFeedPage')],
  ['/rewards', () => import('./pages/RewardsPage')],
  ['/aggregate-calculator', () => import('./pages/AggregateCalculatorPage')],
]);

function warmPublicLink(event: PointerEvent | FocusEvent) {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLAnchorElement>('a[href]');
  if (!link || link.origin !== location.origin || link.hasAttribute('download') || link.target === '_blank') return;
  if (event.type === 'focusin' && !link.matches(':focus-visible')) return;
  if ('button' in event && (event.button !== 0 || !event.isPrimary)) return;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData || !navigator.onLine || link.pathname === location.pathname) return;
  const load = publicRouteChunks.get(link.pathname);
  if (load) void load().catch(() => { /* Normal navigation owns retries. */ });
}

function AppInner() {
  useReferralCapture();
  useBoardlyUIMode();

  useParentNavigationGuard();
  useScrollChromeVisibility();
  useBoardlyMotion();
  useEffect(() => {
    document.addEventListener('pointerdown', warmPublicLink, true);
    document.addEventListener('focusin', warmPublicLink, true);
    return () => {
      document.removeEventListener('pointerdown', warmPublicLink, true);
      document.removeEventListener('focusin', warmPublicLink, true);
    };
  }, []);

  return (
    <DashboardErrorBoundary fallbackTitle="Boardly encountered an issue">
      <WallpaperBackground />
      <ScrollToTop />
      <RouteOpeningStatus />
      <BoardlySuspenseBoundary variant="boot">
        <Routes>
          {import.meta.env.DEV && (
            <Route element={<StandaloneRouteMotion />}><Route path="/dev/zenryu" element={<ZenryuDevPreviewPage />} /></Route>
          )}

          {/* Test Engine */}
          <Route path="/test" element={<DirectLink to="/dashboard/practice" />} />
          <Route element={<StandaloneRouteMotion />}>
            <Route element={<PrivateAttemptEntry />}>
              <Route path="/test/:attemptId/result" element={<TestResultPage />} />
              <Route path="/test/:attemptId" element={<TestRunnerPage />} />
              <Route path="/results/:attemptId" element={<TestResultPage />} />
              <Route path="/history/:attemptId" element={<TestResultPage />} />
              <Route path="/grand-line/test/:testId/run" element={<GrandLineTestRunnerPage />} />
              <Route path="/grand-line/test/:testId/result" element={<GrandLineTestRunnerPage />} />
              <Route path="/grand-line/test/:testId/redo" element={<GrandLineTestRunnerPage />} />
              <Route path="/grand-line/test/:testId/retake" element={<GrandLineTestRunnerPage />} />
              <Route path="/grand-line/tests/:testId/run" element={<GrandLineTestRunnerPage />} />
              <Route path="/grand-line/tests/:testId/result" element={<GrandLineTestRunnerPage />} />
              <Route path="/grand-line/tests/:testId/redo" element={<GrandLineTestRunnerPage />} />
              <Route path="/grand-line/tests/:testId/retake" element={<GrandLineTestRunnerPage />} />
              <Route path="/tests/:testId/run" element={<GrandLineTestRunnerPage />} />
              <Route path="/tests/:testId/result" element={<GrandLineTestRunnerPage />} />
              <Route path="/tests/:testId/redo" element={<GrandLineTestRunnerPage />} />
              <Route path="/tests/:testId/retake" element={<GrandLineTestRunnerPage />} />
            </Route>
          </Route>

          {/* Admin & Super-Admin Portal */}
          <Route
            path="/admin"
            element={
              <Suspense fallback={<AdminNavigationStatus />}>
                <AdminGuard>
                  <AdminLayout />
                </AdminGuard>
              </Suspense>
            }
          >
            <Route index element={<AdminOverviewPage />} />
            <Route path="questions" element={<AdminQuestionsPage />} />
            <Route path="questions/external" element={<ExternalMcqAdminPage />} />
            <Route path="formulas" element={<AdminFormulasPage />} />
            <Route path="formula-bank" element={<AdminFormulasPage />} />
            <Route path="commons" element={<AdminCommonsPage />} />
            <Route path="posts" element={<DirectLink to="/admin/commons" />} />
            <Route path="reviews" element={<AdminCommonsPage />} />
            <Route path="applications" element={<AdminApplicationsPage />} />
            <Route path="payments" element={<AdminPaymentsPage />} />
            <Route path="coupons" element={<DirectLink to="/admin/payments" />} />
            <Route path="ads" element={<AdminAdsPage />} />
            <Route path="examiners" element={<AdminCaptainsPage />} />
            <Route path="captains" element={<AdminCaptainsPage />} />

            {/* SuperAdmin-only pages */}
            <Route path="users" element={<AdminGuard requireSuperAdmin><AdminUsersPage /></AdminGuard>} />
            <Route path="plans" element={<AdminGuard requireSuperAdmin><AdminPlansPage /></AdminGuard>} />
            <Route path="kobans" element={<AdminGuard requireSuperAdmin><AdminKobansPage /></AdminGuard>} />
            <Route path="wallets" element={<AdminGuard requireSuperAdmin><AdminKobansPage /></AdminGuard>} />
            <Route path="wallets/:uid" element={<AdminGuard requireSuperAdmin><AdminKobansPage /></AdminGuard>} />
            <Route path="announcements" element={<AdminGuard requireSuperAdmin><AdminAnnouncementsPage /></AdminGuard>} />
            <Route path="audit-logs" element={<AdminGuard requireSuperAdmin><AdminAuditLogsPage /></AdminGuard>} />
            <Route path="access-requests" element={<AdminGuard requireSuperAdmin><AdminAccessRequestsPage /></AdminGuard>} />
            <Route path="health" element={<AdminGuard requireSuperAdmin><AdminHealthPage /></AdminGuard>} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>

          {/* Dedicated /superadmin area */}
          <Route
            path="/superadmin"
            element={
              <Suspense fallback={<AdminNavigationStatus />}>
                <AdminGuard requireSuperAdmin>
                  <AdminLayout />
                </AdminGuard>
              </Suspense>
            }
          >
            <Route index element={<AdminUsersPage />} />
            <Route path="questions" element={<AdminQuestionsPage />} />
            <Route path="formulas" element={<AdminFormulasPage />} />
            <Route path="formula-bank" element={<AdminFormulasPage />} />
            <Route path="users" element={<AdminUsersPage />} />
            <Route path="plans" element={<AdminPlansPage />} />
            <Route path="kobans" element={<AdminKobansPage />} />
            <Route path="announcements" element={<AdminAnnouncementsPage />} />
            <Route path="examiners" element={<AdminCaptainsPage />} />
            <Route path="captains" element={<AdminCaptainsPage />} />
            <Route path="audit-logs" element={<AdminAuditLogsPage />} />
            <Route path="access-requests" element={<AdminAccessRequestsPage />} />
            <Route path="ads" element={<AdminAdsPage />} />
            <Route path="coupons" element={<DirectLink to="/admin/payments" />} />
            <Route path="health" element={<AdminHealthPage />} />
            <Route path="commons" element={<DirectLink to="/admin/commons" />} />
            <Route path="posts" element={<DirectLink to="/admin/commons" />} />
            <Route path="reviews" element={<DirectLink to="/admin/commons" />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>

          {/* Single Persistent DashboardShell Layout */}
          <Route element={<DashboardShell />}>
            <Route path="/dashboard">
              <Route index element={<OverviewPage />} />
              <Route path="commons" element={<CommonsFeedPage />} />
              <Route path="formulas" element={<FormulaVaultPage />} />
              <Route path="formulas/:formulaId" element={<FormulaVaultPage />} />
              <Route path="formula-vault" element={<FormulaVaultPage />} />
              <Route path="formula-vault/:formulaId" element={<FormulaVaultPage />} />
              <Route path="practice" element={<PracticePage />} />
              <Route path="practice/study" element={<ChapterStudyPage />} />
              <Route path="topic-mastery" element={<TopicMasteryPage />} />
              <Route path="practice/external" element={<ExternalMcqPracticePage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="weak-chapters" element={<DirectLink to="/dashboard/notifications" />} />
              <Route path="streak" element={<StreaksPage />} />
              <Route path="streaks" element={<StreaksPage />} />
              <Route path="history" element={<ResultsListPage />} />
              <Route path="history/:attemptId" element={<TestResultPage />} />
              <Route path="results" element={<ResultsListPage />} />
              <Route path="results/:attemptId" element={<TestResultPage />} />
              <Route path="leaderboard" element={<GrandLineLeaderboardPage />} />
              <Route path="examiners/leaderboard" element={<CaptainLeaderboardPage />} />
              <Route path="captains/leaderboard" element={<CaptainLeaderboardPage />} />
              <Route path="rewards" element={<DirectLink to="/rewards" />} />
              <Route path="past-papers" element={<PlaceholderPage title="Past Papers" />} />
              <Route path="arena" element={<ArenaDashboardPage />} />
              <Route path="ai" element={<AiMentorsPage />} />
              <Route path="ai-tutor" element={<DirectLink to="/dashboard/ai" />} />

              <Route path="study-circles" element={<PlaceholderPage title="Study Circles" />} />
              {/* Boardly Examiner Studio */}
              <Route
                path="examiner"
                element={
                  <RoleGuard requiredRole="examiner">
                    <AmbassadorDashboardPage />
                  </RoleGuard>
                }
              />
              <Route path="captain" element={<DirectLink to="/dashboard/examiner" />} />
              <Route path="ambassador" element={<DirectLink to="/dashboard/examiner" />} />
              <Route path="plan" element={<PlansBillingPage />} />
              <Route path="plans" element={<PlansBillingPage />} />
              <Route path="profile" element={<DirectLink to="/profile" />} />
              <Route path="profile/layout" element={<DirectLink to="/profile" />} />
              <Route path="settings/profile-layout" element={<DirectLink to="/profile" />} />
              <Route path="settings/layout" element={<DirectLink to="/profile" />} />
              <Route path="settings/bookmarks" element={<DirectLink to="/bookmarks" />} />
              <Route path="settings/boardly-plus" element={<PlansBillingPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="settings/:subPage" element={<SettingsPage />} />
              <Route path="bookmarks" element={<BookmarksPage />} />
              <Route path="bookmarks/*" element={<BookmarksPage />} />
              <Route path="menu" element={<DirectLink to="/settings" />} />
              <Route path="contact" element={<DirectLink to="/contact" />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>

            {/* Dedicated Login-Only Top-Level Routes */}
            <Route path="/practice" element={<PracticePage />} />
            <Route path="/results" element={<ResultsListPage />} />
            <Route path="/commons/new" element={<CommonsFeedPage initialCompose={true} />} />
            <Route path="/commons/saved" element={<DirectLink to="/saved" />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/saved" element={<CommonsFeedPage />} />
            <Route path="/bookmarks" element={<BookmarksPage />} />
            <Route path="/bookmarks/*" element={<BookmarksPage />} />
            <Route path="/settings/bookmarks" element={<DirectLink to="/bookmarks" />} />
            <Route path="/settings/profile-layout" element={<DirectLink to="/profile" />} />
            <Route path="/settings/layout" element={<DirectLink to="/profile" />} />
            <Route path="/settings/boardly-plus" element={<PlansBillingPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/settings/:subPage" element={<SettingsPage />} />
            <Route path="/profile/layout" element={<DirectLink to="/profile" />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/profile/edit" element={<ProfilePage editInitially />} />
            <Route path="/wallet" element={<PlansBillingPage />} />
            <Route path="/checkout" element={<PlansBillingPage />} />
          </Route>

          {/* Legacy redirects */}
          <Route path="/profile-layout" element={<DirectLink to="/profile" />} />
          <Route path="/menu" element={<DirectLink to="/settings" />} />
          <Route path="/plan" element={<DirectLink to="/dashboard/plan" />} />
          <Route path="/plans" element={<DirectLink to="/dashboard/plan" />} />
          <Route path="/commons/contact" element={<DirectLink to="/contact" />} />

          {/* Old share URLs resolve to the same content for signed-in and signed-out visitors. */}
          <Route path="/post/:id" element={<DirectLink to="/commons/post" includeId />} />
          <Route path="/posts/:id" element={<DirectLink to="/commons/post" includeId />} />

          <Route path="/dashboard/commons/post/:id" element={<DirectLink to="/commons/post" includeId />} />
          <Route path="/dashboard/commons/subject/:id" element={<DirectLink to="/commons/subject" includeId />} />
          <Route path="/dashboard/commons/trending" element={<DirectLink to="/commons/trending" />} />
          <Route path="/dashboard/commons/following" element={<DirectLink to="/commons/following" />} />
          <Route path="/dashboard/commons/new" element={<DirectLink to="/commons/new" />} />
          <Route path="/dashboard/commons/saved" element={<DirectLink to="/saved" />} />
          <Route path="/dashboard/grand-line" element={<DirectLink to="/grand-line" />} />
          <Route path="/dashboard/captains" element={<DirectLink to="/examiners" />} />
          <Route path="/dashboard/aggregate-calculator" element={<DirectLink to="/aggregate-calculator" />} />
          <Route path="/dashboard/merit-meter" element={<DirectLink to="/aggregate-calculator" />} />
          <Route path="/merit-meter" element={<DirectLink to="/aggregate-calculator" />} />

          <Route element={<StandaloneRouteMotion />}>
          {/* A removed feature never silently sends a visitor to the dashboard. */}
          {['messages', 'dashboard/messages', 'promo', 'promos', 'coupon', 'coupons', 'redeem', 'free-pro'].map((path) => (
            <Route key={path} path={`/${path}/*`} element={<GonePage title="This feature has been retired" message="This link no longer has a destination on Boardly." />} />
          ))}
          </Route>
          {/* AuthLayout owns the header throughout sign-in and redirects. */}
          <Route element={<StandaloneRouteMotion pageHeader />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
          </Route>
          <Route element={<StandaloneRouteMotion />}>
            <Route path="/onboarding" element={<OnboardingPage />} />
            <Route path="/intro" element={<IntroPage />} />
          </Route>

          {/* Boardly Examiner Shortcuts */}
          <Route path="/examiner" element={<DirectLink to="/dashboard/examiner" />} />
          <Route path="/examiner/dashboard" element={<DirectLink to="/dashboard/examiner" />} />
          <Route path="/captain" element={<DirectLink to="/dashboard/examiner" />} />
          <Route path="/captain/dashboard" element={<DirectLink to="/dashboard/examiner" />} />
          <Route path="/nakama-captain" element={<DirectLink to="/examiners" />} />
          <Route path="/ambassador" element={<DirectLink to="/examiners" />} />

          {/* Public & Session-Aware Routes */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<LandingPage />} />
            <Route path="/guides" element={<GuidesPage />} />
            <Route path="/guides/:slug" element={<GuidesPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/features" element={<FeaturesPage />} />
            <Route path="/how-it-works" element={<HowItWorksPage />} />
            <Route path="/faq" element={<FaqPage />} />
            <Route path="/pricing" element={<PricingPage />} />
            <Route path="/practice/:subject" element={<McqSubjectPage />} />
            <Route path="/practice/:subject/:chapter" element={<McqChapterPage />} />
            <Route path="/practice/:university/:subject/:chapter" element={<McqChapterPage />} />

            {/* Boardly Examiner Application (separate minimalist page) */}
            <Route path="/examiner/apply" element={<CaptainApplyPage />} />
            <Route path="/examiners/apply" element={<CaptainApplyPage />} />
            <Route path="/captain/apply" element={<DirectLink to="/examiner/apply" />} />
            <Route path="/captains/apply" element={<DirectLink to="/examiner/apply" />} />

            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/support" element={<DirectLink to="/contact" />} />
            <Route path="/help" element={<DirectLink to="/contact" />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/guidelines" element={<CommunityGuidelinesPage />} />
            <Route path="/commons/guidelines" element={<CommunityGuidelinesPage />} />

            {/* Public MCQ Subject, University & Chapter Pages */}
            <Route path="/mcqs" element={<McqsHubPage />} />
            <Route path="/mcqs/additional-banks" element={<ExternalMcqPracticePage />} />
            <Route path="/mcqs/:subject" element={<McqSubjectPage />} />
            <Route path="/mcqs/:subject/:chapter" element={<McqChapterPage />} />
            <Route path="/mcqs/:university/:subject/:chapter" element={<McqChapterPage />} />

            <Route path="/subjects" element={<McqsHubPage />} />
            <Route path="/subjects/:subjectId" element={<McqSubjectPage />} />
            <Route path="/subjects/:subjectId/:chapter" element={<McqChapterPage />} />

            {/* Public Boardly Commons */}
            <Route path="/commons" element={<CommonsFeedPage />} />
            <Route path="/aggregate-calculator" element={<AggregateCalculatorPage />} />
            <Route path="/formulas" element={<FormulaVaultPage />} />
            <Route path="/formulas/:formulaId" element={<FormulaVaultPage />} />
            <Route path="/formula-vault" element={<FormulaVaultPage />} />
            <Route path="/formula-vault/:formulaId" element={<FormulaVaultPage />} />
            <Route path="/commons/trending" element={<CommonsFeedPage />} />
            <Route path="/commons/following" element={<CommonsFeedPage />} />
            <Route path="/commons/about" element={<CommonsAboutPage />} />
            <Route path="/about-commons" element={<DirectLink to="/commons/about" />} />
            <Route path="/commons/post/:idSlug" element={<PublicPostDetailPage />} />
            <Route path="/commons/subject/:subject" element={<CommonsSubjectPage />} />
            <Route path="/commons/:idSlug" element={<PublicPostDetailPage />} />

            {/* Public Study Material */}
            <Route path="/material" element={<MaterialLibraryPage />} />
            <Route path="/material/subject/:subject" element={<MaterialSubjectPage />} />
            <Route path="/material/:idSlug" element={<MaterialDetailPage />} />
            <Route path="/study-material" element={<MaterialLibraryPage />} />
            <Route path="/study-material/subject/:subject" element={<MaterialSubjectPage />} />
            <Route path="/study-material/:itemId" element={<MaterialDetailPage />} />

            {/* Public Grand Line & Leaderboard */}
            <Route path="/leaderboard" element={<GrandLineLeaderboardPage />} />
            <Route path="/grand-line" element={<GrandLinePage />} />
            <Route path="/grand-line/about" element={<GrandLineAboutPage />} />
            <Route path="/grand-line/leaderboard" element={<GrandLineLeaderboardPage />} />
            <Route path="/grand-line/test/:idSlug" element={<GrandLineTestInfoPage />} />
            <Route path="/grand-line/tests/:idSlug" element={<GrandLineTestInfoPage />} />
            <Route path="/tests" element={<DirectLink to="/grand-line" />} />
            <Route path="/tests/:idSlug" element={<GrandLineTestInfoPage />} />
            <Route path="/arena" element={<ArenaPage />} />

            {/* Public Boardly Examiners Overview, Leaderboard & Profiles */}
            <Route path="/examiners" element={<NakamaCaptainsPage />} />
            <Route path="/examiners/leaderboard" element={<CaptainLeaderboardPage />} />
            <Route path="/examiners/:username" element={<CaptainPublicProfilePage />} />
            <Route path="/captains" element={<DirectLink to="/examiners" />} />
            <Route path="/nakama-captains" element={<DirectLink to="/examiners" />} />
            <Route path="/captain/leaderboard" element={<DirectLink to="/examiners/leaderboard" />} />
            <Route path="/captains/leaderboard" element={<DirectLink to="/examiners/leaderboard" />} />
            <Route path="/captains/:username" element={<CaptainPublicProfilePage />} />

            {/* Public Rewards & Kobans */}
            <Route path="/rewards" element={<RewardsPage />} />
            <Route path="/kobans" element={<KobansPage />} />
            <Route path="/about-kobans" element={<DirectLink to="/kobans" />} />

            {/* Public User Profile & Search */}
            <Route path="/u/:username" element={<PublicUserProfilePage />} />
            <Route path="/profile/:userId" element={<PublicUserProfilePage />} />
            <Route path="/user/:userId" element={<PublicUserProfilePage />} />
            <Route path="/users/:userId" element={<PublicUserProfilePage />} />
            <Route path="/search" element={<SearchPage />} />

            <Route path="/410" element={<GonePage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </BoardlySuspenseBoundary>
      <ProfileModalHost />
      {import.meta.env.DEV && (
        <Suspense fallback={null}>
          <LazyDebugPanel />
        </Suspense>
      )}
    </DashboardErrorBoundary>
  );
}

export function App() {
  return (
    <AuthProvider>
      <LanguageProvider>
        <KobanStyleProvider>
          <ProfileModalProvider>
            <AuthGateProvider>
              <StudentTheme />
            </AuthGateProvider>
          </ProfileModalProvider>
        </KobanStyleProvider>
      </LanguageProvider>
    </AuthProvider>
  );
}

export default App;

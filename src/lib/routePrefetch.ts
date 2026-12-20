import { warmDesktopRoutes } from '@/lib/idleRouteWarmup';

// ─── Route Chunk & Data Prefetching for Instant Tab Switching ───────────────
const prefetchedTabs = new Set<string>();

export function prefetchTabRouteAndData(tabId: string, uid?: string | null): void {
  const key = `${tabId}:${uid || 'anon'}`;
  if (prefetchedTabs.has(key)) return;
  prefetchedTabs.add(key);

  switch (tabId) {
    case 'commons': {
      void import('@/pages/commons/CommonsFeedPage').catch(() => {});
      void import('@/services/commonsService')
        .then((m) => m.fetchCommonsPosts({ feedTab: 'all', pageSize: 15, currentUid: uid }))
        .catch(() => {});
      break;
    }
    case 'home':
    case 'overview': {
      void import('@/pages/dashboard/OverviewPage').catch(() => {});
      void import('@/services/universityMcqService')
        .then((m) => m.fetchUniversities())
        .catch(() => {});
      break;
    }
    case 'practice': {
      void import('@/pages/dashboard/PracticePage').catch(() => {});
      void import('@/services/universityMcqService')
        .then((m) => m.fetchUniversities())
        .catch(() => {});
      break;
    }
    case 'notifications': {
      void import('@/pages/dashboard/NotificationsPage').catch(() => {});
      if (uid && !uid.startsWith('guest_')) {
        void import('@/services/notificationService')
          .then((m) => m.syncUserNotificationsStore(uid))
          .catch(() => {});
      }
      break;
    }
    case 'streaks': {
      void import('@/pages/dashboard/StreaksPage').catch(() => {});
      break;
    }
    case 'profile': {
      void import('@/pages/dashboard/ProfilePage').catch(() => {});
      break;
    }
    case 'menu':
    case 'settings': {
      void import('@/pages/dashboard/SettingsPage').catch(() => {});
      void import('@/components/settings/BoardlySettingsFlow').catch(() => {});
      break;
    }
    case 'rewards': {
      void import('@/pages/RewardsPage').catch(() => {});
      void import('@/services/rewardsService')
        .then((m) => m.prefetchRewardsSummary(uid))
        .catch(() => {});
      break;
    }
    case 'aggregate': {
      void import('@/pages/AggregateCalculatorPage').catch(() => {});
      break;
    }
    case 'ai': {
      void import('@/pages/dashboard/AiMentorsPage').catch(() => {});
      break;
    }
    case 'admin': {
      void import('@/components/admin/AdminGuard').catch(() => {});
      void import('@/components/admin/AdminLayout').catch(() => {});
      void import('@/pages/admin/AdminOverviewPage').catch(() => {});
      break;
    }
    default:
      break;
  }
}

/** Stagger mobile code downloads without initiating student data requests. */
export function scheduleIdleTabPrefetch(): () => void {
  if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches) {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || /2g|3g/.test(connection?.effectiveType ?? '')) return () => {};
    const pages = [
      () => import('@/pages/dashboard/ProfilePage'),
      () => import('@/pages/commons/CommonsFeedPage'),
      () => import('@/pages/dashboard/StreaksPage'),
    ];
    let stopped = false;
    let timer: number;
    const warm = async () => {
      if (stopped || document.hidden) return;
      const page = pages.shift();
      if (!page) return;
      try { await page(); } catch { /* Navigation retries on demand. */ }
      if (!stopped && pages.length) timer = window.setTimeout(warm, 800);
    };
    timer = window.setTimeout(warm, 1200);
    return () => { stopped = true; window.clearTimeout(timer); };
  }
  return warmDesktopRoutes([
    () => import('@/pages/dashboard/PracticePage'),
    () => import('@/pages/dashboard/StreaksPage'),
  ]);
}

/** Pointer intent should never fire an extra data request or notification sync. */
export function warmStudentRoute(tab: string) {
  switch (tab) {
    case 'commons': void import('@/pages/commons/CommonsFeedPage').catch(() => {}); break;
    case 'overview':
    case 'home': void import('@/pages/dashboard/OverviewPage').catch(() => {}); break;
    case 'settings': void import('@/pages/dashboard/SettingsPage').catch(() => {}); break;
    case 'practice': void import('@/pages/dashboard/PracticePage').catch(() => {}); break;
    case 'profile': void import('@/pages/dashboard/ProfilePage').catch(() => {}); break;
    case 'rewards': void import('@/pages/RewardsPage').catch(() => {}); break;
    case 'aggregate': void import('@/pages/AggregateCalculatorPage').catch(() => {}); break;
    case 'ai': void import('@/pages/dashboard/AiMentorsPage').catch(() => {}); break;
    case 'streaks': void import('@/pages/dashboard/StreaksPage').catch(() => {}); break;
  }
}

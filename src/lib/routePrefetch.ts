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

/** Desktop may warm two lightweight navigation destinations, without data reads. */
export function scheduleIdleTabPrefetch(): () => void {
  return warmDesktopRoutes([
    () => import('@/pages/dashboard/PracticePage'),
    () => import('@/pages/dashboard/StreaksPage'),
  ]);
}

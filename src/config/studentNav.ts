import type { BottomNavTabId } from '@/lib/navStore';

export type StudentNavItemId = 'commons' | 'home' | 'messages' | 'ai' | 'streaks' | 'crew';

export interface StudentNavItemConfig {
  id: StudentNavItemId;
  navStoreId?: BottomNavTabId;
  label: string;
  to?: string;
  onClick?: () => void;
  /** Route path used for active state fallback when outside navStore */
  matchPrefixes: string[];
  /** Prefetch key compatible with prefetchTabRouteAndData */
  prefetchKey: BottomNavTabId | 'ai';
}

export const STUDENT_NAV_ORDER: readonly StudentNavItemId[] = [
  'commons',
  'home',
  'messages',
  'ai',
  'streaks',
  'crew',
] as const;

export interface BuildStudentNavParams {
  isAuthenticated: boolean;
  homeUrl: string;
  t: (key: string, params?: Record<string, string | number>) => string;
  requireAuth: (actionLabel: string) => void;
}

/**
 * Single source of truth for student navigation across both
 * the mobile floating bottom nav pill (<1024px) and the desktop left sidebar (>=1024px).
 */
export function buildStudentNavItems({
  isAuthenticated,
  homeUrl,
  t,
  requireAuth,
}: BuildStudentNavParams): StudentNavItemConfig[] {
  const crewLink = isAuthenticated ? '/dashboard/crew' : '/crew';
  const commonsLink = isAuthenticated ? '/dashboard/commons' : '/commons';

  return [
    {
      id: 'commons',
      navStoreId: 'commons',
      prefetchKey: 'commons',
      to: commonsLink,
      label: t('nav.commons'),
      matchPrefixes: ['/dashboard/commons', '/commons', '/saved', '/post/'],
    },
    {
      id: 'home',
      navStoreId: 'home',
      prefetchKey: 'home',
      to: isAuthenticated ? '/dashboard' : homeUrl,
      label: t('nav.dashboard'),
      matchPrefixes: ['/dashboard', '/menu', '/dashboard/menu'],
    },
    isAuthenticated
      ? {
          id: 'messages',
          navStoreId: 'messages',
          prefetchKey: 'messages',
          to: '/dashboard/messages',
          label: t('nav.messages'),
          matchPrefixes: ['/dashboard/messages', '/messages'],
        }
      : {
          id: 'messages',
          navStoreId: 'messages',
          prefetchKey: 'messages',
          label: t('nav.messages'),
          matchPrefixes: ['/dashboard/messages', '/messages'],
          onClick: () => requireAuth(t('nav.messages')),
        },
    isAuthenticated
      ? {
          id: 'ai',
          prefetchKey: 'ai',
          to: '/dashboard/ai',
          label: t('nav.aiMentors'),
          matchPrefixes: ['/dashboard/ai'],
        }
      : {
          id: 'ai',
          prefetchKey: 'ai',
          label: t('nav.aiMentors'),
          matchPrefixes: ['/dashboard/ai'],
          onClick: () => requireAuth('chat with Boardly AI Mentors'),
        },
    isAuthenticated
      ? {
          id: 'streaks',
          navStoreId: 'streaks',
          prefetchKey: 'streaks',
          to: '/dashboard/streaks',
          label: t('nav.streak'),
          matchPrefixes: ['/dashboard/streaks', '/dashboard/streak'],
        }
      : {
          id: 'streaks',
          navStoreId: 'streaks',
          prefetchKey: 'streaks',
          label: t('nav.streak'),
          matchPrefixes: ['/dashboard/streaks', '/dashboard/streak'],
          onClick: () => requireAuth(t('nav.streaks')),
        },
    {
      id: 'crew',
      navStoreId: 'crew',
      prefetchKey: 'crew',
      to: crewLink,
      label: t('nav.friends'),
      matchPrefixes: ['/dashboard/crew', '/crew'],
    },
  ];
}

export function resolveActiveStudentNavId(
  pathname: string,
  activeTabId: BottomNavTabId | null
): StudentNavItemId | null {
  if (pathname === '/dashboard/ai' || pathname.startsWith('/dashboard/ai/')) {
    return 'ai';
  }
  if (
    pathname === '/settings' ||
    pathname.startsWith('/settings/') ||
    pathname === '/dashboard/settings' ||
    pathname.startsWith('/dashboard/settings/')
  ) {
    return null;
  }
  if (activeTabId === 'menu') return null;
  if (
    activeTabId === 'commons' ||
    activeTabId === 'home' ||
    activeTabId === 'messages' ||
    activeTabId === 'streaks' ||
    activeTabId === 'crew'
  ) {
    return activeTabId;
  }
  return null;
}

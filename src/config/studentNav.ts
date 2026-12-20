import type { BottomNavTabId } from '@/lib/navStore';

export type StudentNavItemId = 'commons' | 'home' | 'ai' | 'streaks' | 'aggregate';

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
  'ai',
  'streaks',
  'aggregate',
] as const;

export interface BuildStudentNavParams {
  isAuthenticated: boolean;
  homeUrl: string;
  t: (key: string, params?: Record<string, string | number>) => string;
  requireAuth: (actionLabel: string, onAuthorized?: () => void, destination?: string) => void;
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
          onClick: () => requireAuth('chat with Boardly AI Mentors', undefined, '/dashboard/ai'),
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
          onClick: () => requireAuth(t('nav.streaks'), undefined, '/dashboard/streaks'),
        },
    {
      id: 'aggregate',
      navStoreId: 'aggregate',
      prefetchKey: 'aggregate',
      to: '/aggregate-calculator',
      label: t('nav.aggregate'),
      matchPrefixes: ['/aggregate-calculator'],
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
    activeTabId === 'aggregate' ||
    activeTabId === 'streaks'
  ) {
    return activeTabId;
  }
  return null;
}

type StudentSidebarItemId = StudentNavItemId | 'library' | 'leaderboard' | 'settings' | 'profile';

function matchesPath(pathname: string, routes: string[]): boolean {
  return routes.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

/** Match dedicated sidebar pages before consulting the optimistic primary nav store. */
export function resolveActiveStudentSidebarId(
  pathname: string,
  activeTabId: BottomNavTabId | null
): StudentSidebarItemId | null {
  if (matchesPath(pathname, ['/formulas', '/formula-vault', '/dashboard/formulas', '/dashboard/formula-vault', '/material', '/study-material'])) return 'library';
  if (matchesPath(pathname, ['/leaderboard', '/dashboard/leaderboard', '/grand-line/leaderboard'])) return 'leaderboard';
  if (matchesPath(pathname, ['/settings', '/dashboard/settings'])) return 'settings';
  if (matchesPath(pathname, ['/profile', '/dashboard/profile'])) return 'profile';
  return resolveActiveStudentNavId(pathname, activeTabId);
}

/** Profiles use their own back and settings controls, not the student dock. */
export function isStudentProfileRoute(pathname: string): boolean {
  return /^\/(?:dashboard\/)?profile(?:\/|$)/.test(pathname)
    || /^\/(?:u|user|users)\/[^/]+/.test(pathname);
}

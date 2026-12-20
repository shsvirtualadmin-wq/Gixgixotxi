import { KobanIcon } from '@/components/koban/KobanIcon';
import { DirectLinkAccessDenied } from '@/components/layout/DirectLink';
import { Logo } from '@/components/ui/Logo';
import { RouteMotionMarker } from '../layout/RouteMotion';
import {
  useState,
  useEffect,
  Suspense,
  useCallback,
  useMemo,
  useRef,
  type ComponentType,
} from 'react';
import { NavLink, Outlet, Link, useNavigate, useLocation, Navigate } from 'react-router-dom';
import {
  Home,
  Users,
  Database,
  FileCheck2,
  CreditCard,
  Terminal,
  LogOut,
  ShieldAlert,
  ArrowLeft,
  Activity,
  Award,
  Megaphone,
  Lock,
  KeyRound,
  MessageSquare,
  BookOpen,
  Sparkles,
  Eye,
  Menu,
  X,
  Sun,
  Moon,
  Radio,
  Search,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  buildFullPath,
  buildLoginRedirectUrl,
  evaluateAdminRouteAccess,
  persistPostLoginRedirect,
} from '@/utils/routeGuards';
import { safetyCleanupScrollLocks } from '@/utils/scrollLock';
import {
  scheduleIdleAdminRouteWarmup,
  prefetchAdminTabChunk,
  fetchAdminNavBadgesSWR,
  getCachedAdminNavBadges,
  patchCachedModerationBadge,
} from '@/services/adminTabCache';
import { clearGenericErrorToasts } from '@/lib/api';
import type { PermissionKey } from '@/constants/permissions';
import { AdminNavigationStatus } from './AdminNavigationStatus';
import { DelayedRoutePlaceholder } from '@/components/layout/DelayedRoutePlaceholder';
import { AdminThemeProvider, useAdminTheme } from '@/components/admin/AdminThemeContext';
import '@/styles/adminGlass.css';
import '@/styles/adminWorkspace.css';

interface AdminNavItem {
  to: string;
  label: string;
  group: string;
  icon: ComponentType<{ size?: number | string; className?: string }>;
  end?: boolean;
  permission?: PermissionKey;
  superAdminOnly?: boolean;
  badgeKey?: 'accessRequests' | 'moderation';
}

const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  // Overview
  { to: '/admin', label: 'Overview', group: 'Daily work', icon: Home, end: true },

  // People
  {
    to: '/admin/users',
    label: 'Users',
    group: 'Daily work',
    icon: Users,
    permission: 'users.view',
    superAdminOnly: true,
  },
  {
    to: '/admin/examiners',
    label: 'Examiners',
    group: 'Learning',
    icon: Award,
    permission: 'tests.manage',
    superAdminOnly: true,
  },
  {
    to: '/admin/applications',
    label: 'Applications',
    group: 'Daily work',
    icon: FileCheck2,
    permission: 'users.role',
  },
  {
    to: '/admin/access-requests',
    label: 'Access requests',
    group: 'Daily work',
    icon: KeyRound,
    permission: 'audit.view',
    superAdminOnly: true,
    badgeKey: 'accessRequests',
  },

  // Money
  {
    to: '/admin/payments',
    label: 'Payments',
    group: 'Daily work',
    icon: CreditCard,
    permission: 'users.plan',
  },
  {
    to: '/admin/kobans',
    label: 'Wallets',
    group: 'Business',
    icon: ({ size, className }) => <KobanIcon size={typeof size === 'number' ? size : 17} className={className} decorative />,
    permission: 'coupons.grant',
    superAdminOnly: true,
  },
  {
    to: '/admin/plans',
    label: 'Plans',
    group: 'Business',
    icon: Sparkles,
    permission: 'users.plan',
    superAdminOnly: true,
  },

  // Content
  {
    to: '/admin/questions',
    label: 'Questions',
    group: 'Learning',
    icon: Database,
    permission: 'mcq.manage',
  },
  {
    to: '/admin/formulas',
    label: 'Formulas',
    group: 'Learning',
    icon: BookOpen,
    permission: 'mcq.manage',
  },
  {
    to: '/admin/commons',
    label: 'Commons',
    group: 'Learning',
    icon: MessageSquare,
    permission: 'content.delete',
    badgeKey: 'moderation',
  },

  // Growth
  {
    to: '/admin/announcements',
    label: 'Announcements',
    group: 'Business',
    icon: Megaphone,
    permission: 'announcements.manage',
    superAdminOnly: true,
  },
  {
    to: '/admin/ads',
    label: 'Ads',
    group: 'Business',
    icon: Radio,
  },


  // System
  {
    to: '/admin/health',
    label: 'Health',
    group: 'System',
    icon: Activity,
    superAdminOnly: true,
  },
  {
    to: '/admin/audit-logs',
    label: 'Audit logs',
    group: 'System',
    icon: Terminal,
    permission: 'audit.view',
    superAdminOnly: true,
  },
];

function AdminLayoutInner() {
  const {
    user,
    authStatus,
    isGuest,
    profileLoading,
    tokenClaims,
    isAdmin,
    isSuperAdmin,
    hasPermission,
    isSessionVerified,
    otpVerificationState,
    signOutUser,
  } = useAuth();
  const { theme, isDark, toggleTheme } = useAdminTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const cachedBadges = getCachedAdminNavBadges();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [moreToolsOpen, setMoreToolsOpen] = useState(false);
  const [navQuery, setNavQuery] = useState('');
  const toolSearch = useRef<HTMLInputElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(
    cachedBadges?.pendingRequestsCount ?? 0
  );
  const [pendingModerationCount, setPendingModerationCount] = useState(
    cachedBadges?.pendingModerationCount ?? 0
  );

  // Close mobile menu and clean locks on route change
  useEffect(() => {
    setMobileNavOpen(false);
    setNavQuery('');
    safetyCleanupScrollLocks();
    clearGenericErrorToasts();
    window.scrollTo(0, 0);
  }, [location.pathname]);

  // Combined SWR badge loader (mount + explicit events only)
  const canModerateCommons = isSuperAdmin || hasPermission('content.delete');
  useEffect(() => {
    if (!user || (!isAdmin && !isSuperAdmin)) {
      setPendingRequestsCount(0);
      setPendingModerationCount(0);
      return;
    }
    let cancelled = false;
    let generation = 0;
    let moderationVersion = 0;
    const loadBadges = async (force = false) => {
      const current = ++generation;
      const version = moderationVersion;
      try {
        const res = await fetchAdminNavBadgesSWR({
          includeAccessRequests: isSuperAdmin,
          includeModeration: canModerateCommons,
          force,
        });
        if (!cancelled && current === generation) {
          setPendingRequestsCount(res.pendingRequestsCount);
          if (version === moderationVersion) setPendingModerationCount(res.pendingModerationCount);
        }
      } catch {
        // non-fatal
      }
    };

    const handleAccessRequestsUpdated = () => {
      void loadBadges(true);
    };

    const handleModerationUpdated = (ev: Event) => {
      const detailCount = (ev as CustomEvent<{ count?: number }>).detail?.count;
      if (typeof detailCount === 'number' && Number.isFinite(detailCount)) {
        const nextCount = Math.max(0, Math.floor(detailCount));
        moderationVersion++;
        patchCachedModerationBadge(nextCount);
        setPendingModerationCount(nextCount);
      } else {
        void loadBadges(true);
      }
    };

    void loadBadges(false);
    window.addEventListener('boardly:access-requests-updated', handleAccessRequestsUpdated);
    window.addEventListener('boardly:moderation-updated', handleModerationUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('boardly:access-requests-updated', handleAccessRequestsUpdated);
      window.removeEventListener('boardly:moderation-updated', handleModerationUpdated);
    };
  }, [user, isAdmin, isSuperAdmin, canModerateCommons]);

  // Prefetch admin tab chunks and SWR data during idle time
  useEffect(() => {
    if (!profileLoading && user && isSessionVerified && isAdmin) {
      return scheduleIdleAdminRouteWarmup();
    }
  }, [profileLoading, user, isSessionVerified, isAdmin, isSuperAdmin]);

  const handleSignOut = async () => {
    setMobileNavOpen(false);
    await signOutUser({ force: true });
    try {
      sessionStorage.removeItem('boardly_post_login_redirect');
    } catch {
      // ignore
    }
    navigate('/login', { replace: true });
  };

  const visibleNavItems = useMemo(
    () => ADMIN_NAV_ITEMS.filter((item) => !item.superAdminOnly || isSuperAdmin),
    [isSuperAdmin]
  );

  const groupedNav = useMemo(() => {
    const groupFor: Record<string, string> = {
      Overview: 'Workspace',
      Users: 'People',
      Applications: 'People',
      'Access requests': 'People',
      Questions: 'Academics',
      Examiners: 'Academics',
      Formulas: 'Academics',
      Commons: 'Community',
      Payments: 'Finance',
      Plans: 'Finance',
      Wallets: 'Finance',
      Announcements: 'Growth',
      Ads: 'Growth',
      Health: 'More tools',
      'Audit logs': 'More tools',
    };
    const aliases: Record<string, string> = {
      Users: 'students accounts profiles',
      Applications: 'student admissions approvals',
      'Access requests': 'permissions approvals',
      Questions: 'mcqs question bank import',
      Examiners: 'teachers test management',
      Formulas: 'formula sheets learning',
      Commons: 'community reports moderation posts',
      Payments: 'fees receipts billing',
      Plans: 'subscriptions pricing',
      Wallets: 'kobans coins credits',
      Announcements: 'notices messages',
      Ads: 'advertisements campaigns',
      Health: 'diagnostics errors',
      'Audit logs': 'security activity history',
    };
    const groups: Array<{ name: string; items: AdminNavItem[] }> = [];
    const terms = navQuery.toLowerCase().trim().split(/\s+/).filter(Boolean);
    for (const item of visibleNavItems) {
      const groupName = groupFor[item.label] || 'More';
      const searchable = `${item.label} ${groupName} ${aliases[item.label] || ''}`.toLowerCase();
      if (!terms.every((term) => searchable.includes(term))) continue;
      const existing = groups.find((group) => group.name === groupName);
      if (existing) existing.items.push(item);
      else groups.push({ name: groupName, items: [item] });
    }
    const groupOrder = ['Workspace', 'People', 'Academics', 'Community', 'Finance', 'Growth', 'System', 'More'];
    const itemOrder = [
      '/admin', '/admin/users', '/admin/applications', '/admin/access-requests',
      '/admin/questions', '/admin/examiners', '/admin/formulas', '/admin/commons',
      '/admin/payments', '/admin/plans', '/admin/kobans',
      '/admin/announcements', '/admin/ads', '/admin/health', '/admin/audit-logs',
    ];
    for (const group of groups) {
      group.items.sort((a, b) => itemOrder.indexOf(a.to) - itemOrder.indexOf(b.to));
    }
    return groups.sort((a, b) => groupOrder.indexOf(a.name) - groupOrder.indexOf(b.name));
  }, [visibleNavItems, navQuery]);

  const activeNavItem = useMemo(() => {
    return visibleNavItems.find((item) => {
      const base = item.to.split('?')[0];
      if (item.end) {
        return location.pathname === base || (base === '/admin' && location.pathname === '/admin/');
      }
      return location.pathname === base || location.pathname.startsWith(base + '/');
    });
  }, [visibleNavItems, location.pathname]);

  const mobilePageLabel = activeNavItem?.label || (isSuperAdmin ? 'Super Admin' : 'Admin');

  const isNavItemLocked = useCallback(
    (item: AdminNavItem): boolean => {
      if (isSuperAdmin) return false;
      if (item.superAdminOnly) return true;
      if (!item.permission) return false;
      return !hasPermission(item.permission);
    },
    [isSuperAdmin, hasPermission]
  );

  const getPendingBadgeCount = useCallback(
    (item: AdminNavItem): number => {
      if (item.badgeKey === 'accessRequests') {
        return isSuperAdmin ? pendingRequestsCount : 0;
      }
      if (item.badgeKey === 'moderation') {
        return canModerateCommons ? pendingModerationCount : 0;
      }
      return 0;
    },
    [isSuperAdmin, pendingRequestsCount, canModerateCommons, pendingModerationCount]
  );

  // Fail-closed route guard before rendering any admin shell or children
  const adminAccess = evaluateAdminRouteAccess({
    pathname: location.pathname,
    authStatus,
    profileLoading,
    hasUser: Boolean(user),
    isGuest,
    tokenClaimsVerified: Boolean(tokenClaims?.verified),
    isAdmin,
    isSuperAdmin,
    otpStatus: otpVerificationState.status,
    otpPurpose: otpVerificationState.purpose,
    isSessionVerified,
  });

  if (adminAccess.action === 'loading') {
    return <AdminNavigationStatus message="Checking admin access…" />;
  }
  if (adminAccess.action === 'redirect_login' || adminAccess.action === 'redirect_verify_email') {
    const fullTarget = buildFullPath(location.pathname, location.search, location.hash);
    persistPostLoginRedirect(fullTarget);
    const dest =
      adminAccess.action === 'redirect_verify_email'
        ? `/verify-email?redirect=${encodeURIComponent(fullTarget)}`
        : buildLoginRedirectUrl(location.pathname, location.search, location.hash);
    return <Navigate to={dest} replace />;
  }
  if (adminAccess.action === 'redirect_dashboard') {
    return <DirectLinkAccessDenied area="the admin workspace" />;
  }
  if (adminAccess.action === 'redirect_admin') {
    return <DirectLinkAccessDenied area="this Super Admin page" />;
  }

  return (
    <div
      data-admin-shell="true"
      data-admin-workspace="true"
      data-admin-glass="1"
      data-admin-theme={theme}
    >
      <a href="#bw-admin-main" className="bw-skip">Skip to admin content</a>
      <div className="sa-app">
        {/* ─── BORDERLESS, TRANSPARENT NAVIGATION BAR (Desktop Sidebar + Mobile Collapsible) ─── */}
        <nav
          aria-label="Admin workspace"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && mobileNavOpen) {
              setMobileNavOpen(false);
              setNavQuery('');
              menuButton.current?.focus();
            }
          }}
          className={`sa-nav ${mobileNavOpen ? 'open' : ''}`}
        >
          <div className="sa-nav-top">
            <div className="sa-nav-head">
              <Link to="/admin" onClick={() => { setMobileNavOpen(false); setNavQuery(''); }} className="sa-lg" aria-label="Boardly admin overview">
                <Logo compact height={32} aria-hidden="true" />
              </Link>
            </div>
            <div className="sa-sb">
              {isSuperAdmin ? 'Super Admin' : 'Admin'}
            </div>

            <div className="sa-nav-controls">
              <button
                type="button"
                ref={menuButton}
                className="sa-bt sa-so sa-mbtn"
                aria-expanded={mobileNavOpen}
                aria-controls="sa-nav-links-panel"
                onClick={() => {
                  if (mobileNavOpen) setNavQuery('');
                  setMobileNavOpen(!mobileNavOpen);
                }}
              >
                {mobileNavOpen ? <X size={16} /> : <Menu size={16} />}
                <span className="truncate">{mobilePageLabel}</span>
              </button>

              <button
                type="button"
                data-testid="admin-theme-toggle"
                className="sa-bt sa-so sa-thm"
                onClick={toggleTheme}
                aria-label={isDark ? 'Switch admin appearance to light mode' : 'Switch admin appearance to dark mode'}
                title={isDark ? 'Switch admin appearance to light mode' : 'Switch admin appearance to dark mode'}
              >
                {isDark ? <Sun size={16} /> : <Moon size={16} />}
              </button>
            </div>
          </div>

          <div id="sa-nav-links-panel" className="sa-nav-links">
            <div className="bw-nav-search" role="search">
              <Search size={16} aria-hidden="true" />
              <input ref={toolSearch} style={{ minWidth: 0, flex: 1, fontSize: 16 }} type="text" inputMode="search" onKeyDown={event => { if (event.key === 'Escape' && navQuery) { event.stopPropagation(); setNavQuery(''); } }} aria-label="Find admin tools" placeholder="Search tools" value={navQuery} onChange={(event) => setNavQuery(event.target.value)} />
              {navQuery && <button type="button" className="min-h-11 shrink-0 px-2 text-xs font-semibold" onClick={() => { setNavQuery(''); toolSearch.current?.focus(); }}>Clear</button>}
            </div>
            {navQuery.trim() && groupedNav.length > 0 && <p role="status" className="px-3 py-1 text-xs">{groupedNav.reduce((sum, group) => sum + group.items.length, 0)} matching tools</p>}
            {groupedNav.length === 0 && <p className="bw-nav-empty" role="status">No matching tools.</p>}
            {groupedNav.map((group) => (
              <div key={group.name} className="bw-nav-group">
                {group.name === 'More tools' && !navQuery.trim() ? (
                  <button
                    type="button"
                    className="bw-nav-more-toggle"
                    aria-expanded={moreToolsOpen || Boolean(navQuery.trim())}
                    onClick={() => setMoreToolsOpen((open) => !open)}
                  >
                    <span>{group.name}</span>
                    <span aria-hidden="true">{moreToolsOpen || navQuery.trim() ? '−' : '+'}</span>
                  </button>
                ) : (
                  <div className="sa-g">{group.name}</div>
                )}
                {(group.name !== 'More tools' || moreToolsOpen || Boolean(navQuery.trim())) && group.items.map((item) => {
                  const Icon = item.icon;
                  const locked = isNavItemLocked(item);
                  const badgeCount = locked ? 0 : getPendingBadgeCount(item);
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onPointerEnter={(event) => {
                        // A mobile tap should navigate, not start speculative admin reads first.
                        if (event.pointerType === 'mouse' && !locked) prefetchAdminTabChunk(item.to);
                      }}
                      onClick={() => { setMobileNavOpen(false); setNavQuery(''); }}
                      className={({ isActive }) =>
                        `sa-ni ${isActive ? 'on' : ''} ${locked ? 'opacity-65' : ''}`
                      }
                    >
                      <Icon size={17} className="shrink-0" />
                      <span className="truncate">{item.label}</span>
                      {locked && (
                        <Lock
                          size={13}
                          className="sa-ni-lock shrink-0"
                          aria-label="Requires approval"
                        />
                      )}
                      {badgeCount > 0 && (
                        <span className="sa-ni-badge">{badgeCount}</span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            ))}

            <div className="bw-nav-footer">
            <Link
              to="/dashboard"
              onClick={() => setMobileNavOpen(false)}
              className="sa-ni s"
              title="Open existing student view"
            >
              <Eye size={17} className="shrink-0" />
              <span className="truncate">Student view</span>
            </Link>

            <button
              type="button"
              onClick={handleSignOut}
              className="sa-ni text-[var(--sa-mu)] hover:text-[var(--sa-bd)]"
              title="Sign out"
            >
              <LogOut size={16} className="shrink-0" />
              <span className="truncate">Sign out</span>
            </button>
            </div>
          </div>
        </nav>

        {/* ─── MAIN CONTENT VIEWPORT ─────────────────────────────────────────── */}
        <main className="sa-main" id="bw-admin-main" tabIndex={-1} data-boardly-motion-route>
          {!isAdmin && !isSuperAdmin ? (
            <div className="flex items-center justify-center py-12 px-4">
              <div className="sa-cd max-w-[460px] w-full text-center items-center p-6 sm:p-8">
                <div className="w-14 h-14 rounded-full bg-[var(--sa-bdb)] text-[var(--sa-bd)] flex items-center justify-center">
                  <ShieldAlert size={28} />
                </div>
                <h1 className="ag-dot-heading text-[24px] m-0">Admin access restricted</h1>
                <p className="text-[14px] text-[var(--sa-mu)] leading-relaxed m-0">
                  This portal is strictly reserved for Boardly administrators. Your account (
                  <strong className="text-[var(--sa-ink)] font-semibold">{user?.email}</strong>)
                  does not have administrator authority.
                </p>
                <Link to="/dashboard" className="sa-bt sa-pr w-full justify-center mt-2">
                  <ArrowLeft size={16} />
                  <span>Return to student dashboard</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="w-full min-w-0">
              {/* Keep the current tool visible during a chunk load; the workspace stays interactive. */}
              <Suspense fallback={<DelayedRoutePlaceholder />}>
                <Outlet />
                <RouteMotionMarker />
              </Suspense>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export function AdminLayout() {
  return (
    <AdminThemeProvider>
      <AdminLayoutInner />
    </AdminThemeProvider>
  );
}

export default AdminLayout;

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');

test('signed-in routes handle lazy loading inside the dashboard shell', () => {
  const shell = read('components/dashboard/DashboardShell.tsx');
  const boundary = read('components/dashboard/DashboardRouteBoundary.tsx');
  assert.match(shell, /<DashboardRouteBoundary>\{currentOutlet\}<RouteMotionMarker \/><\/DashboardRouteBoundary>/);
  assert.match(boundary, /<PageRouteBoundary>\{children\}<\/PageRouteBoundary>/);
  const pageBoundary = read('components/layout/PageRouteBoundary.tsx');
  assert.match(pageBoundary, /<Suspense key=\{route\}/);
  assert.match(pageBoundary, /role="status" aria-label="Opening page"/);
  // Commons sub-tabs and Settings subpages deliberately share one revealed shell.
  assert.ok(pageBoundary.includes("'/commons'"));
  assert.ok(pageBoundary.includes("'/settings'"));
});

test('a touch directly opens the chosen route without awaiting speculative prefetch', () => {
  const dock = read('components/dashboard/DashboardBottomNav.tsx');
  const taps = dock.slice(dock.indexOf('const commitInteractiveTab'), dock.indexOf('const quickMenu ='));
  assert.match(taps, /navigate\(item\.to\)/);
  assert.match(taps, /item\.onClick\(\)/);
  assert.doesNotMatch(taps, /prefetchTabRouteAndData|await /);
  // Full home/Commons prefetch is deliberately allowed only with an online,
  // non-save-data touch intent. Settings is a normal More-panel Link now.
  assert.match(dock, /touchIntent && !network\?\.saveData && navigator\.onLine && \['home', 'commons'\]\.includes\(tab\)/);
  const panel = read('components/dashboard/DashboardMorePanel.tsx');
  assert.match(panel, /\['\/settings', t\('nav.settings'\), Settings, 'settings'\]/);
  assert.match(panel, /<Link key=\{url\} to=\{url\} onClick=\{onNavigate\}/);
});

test('opening Settings does not import the Customize or AI services before their sections are opened', () => {
  const flow = read('components/settings/BoardlySettingsFlow.tsx');
  for (const module of ['./customize/CustomizeHubFlow', './SettingsAiPrivacy', './SettingsAiUsageRow']) {
    assert.ok(flow.includes(`import('${module}')`));
    assert.ok(!flow.includes(`from '${module}'`));
  }
  assert.doesNotMatch(flow, /from '@\/services\/aiMentorsService'|useAiCredits\(\)/);
});

test('public, session-aware and account routes keep the shell responsive during a delayed import', () => {
  const boundary = read('components/layout/PageRouteBoundary.tsx');
  assert.match(boundary, /<Suspense key=\{route\}/);
  assert.match(boundary, /role="status"/);
  for (const name of ['PublicLayout', 'AppLayout', 'RouteMotion']) {
    const file = read(`components/layout/${name}.tsx`);
    assert.match(file, /<PageRouteBoundary>[\s\S]*?<Outlet\s*\/>[\s\S]*?<\/PageRouteBoundary>/);
  }
  const admin = read('components/admin/AdminLayout.tsx');
  assert.match(admin, /<Suspense fallback=\{<DelayedRoutePlaceholder \/>\}>[\s\S]*?<Outlet \/>[\s\S]*?<RouteMotionMarker \/>/);
});

test('profile hover and delayed Settings sections do not block navigation', () => {
  const header = read('components/layout/AppHeader.tsx');
  assert.match(header, /event\.pointerType === 'mouse'\) prefetchTabRouteAndData\('profile'/);
  assert.doesNotMatch(header, /getCanonicalFollowList|levelQuery|onFocus=\{warmProfile\}/);
  const settings = read('components/settings/BoardlySettingsFlow.tsx');
  for (const key of ['security', 'privacy']) {
    assert.ok(settings.includes(`<Suspense fallback={<SettingsPage title={t('settings.${key}')}`));
  }
});

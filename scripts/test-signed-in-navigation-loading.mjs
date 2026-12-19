import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');

test('signed-in routes handle lazy loading inside the dashboard shell', () => {
  const shell = read('components/dashboard/DashboardShell.tsx');
  const boundary = read('components/dashboard/DashboardRouteBoundary.tsx');
  assert.match(shell, /<DashboardRouteBoundary pathname=\{pathname\} isGuest=\{isGuest\}>/);
  assert.match(boundary, /<Suspense key=\{pathname\} fallback=\{loading\}>/);
  assert.match(boundary, /to: '\/dashboard'/);
  assert.match(boundary, /to: '\/dashboard\/streaks'/);
  assert.match(boundary, /isGuest \? '\/grand-line' : '\/dashboard\/arena\?tab=mock-exams'/);
});

test('a touch directly opens the chosen route without route-and-data prefetch', () => {
  const dock = read('components/dashboard/DashboardBottomNav.tsx');
  const taps = dock.slice(dock.indexOf('const commitInteractiveTab'), dock.indexOf('// Nearest interactive tab helper'));
  assert.match(taps, /navigate\(item\.to\)/);
  assert.match(taps, /navigate\('\/settings'\)/);
  assert.doesNotMatch(taps, /prefetchTabRouteAndData/);
  assert.equal([...dock.matchAll(/if \(e\.pointerType === 'mouse'\) prefetchTabRouteAndData/g)].length, 2);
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
  assert.match(boundary, /<Suspense key=\{pathname\}/);
  assert.match(boundary, /role="status"/);
  for (const name of ['PublicLayout', 'AppLayout', 'RouteMotion']) {
    const file = read(`components/layout/${name}.tsx`);
    assert.match(file, /<PageRouteBoundary>[\s\S]*?<Outlet\s*\/>[\s\S]*?<\/PageRouteBoundary>/);
  }
  const admin = read('components/admin/AdminLayout.tsx');
  assert.match(admin, /<Suspense\s+key=\{location\.pathname\}\s+fallback=\{<AdminNavigationStatus/);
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

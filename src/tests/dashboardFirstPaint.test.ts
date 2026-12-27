import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (path: string) => fs.readFileSync(path, 'utf8');

test('dashboard keeps the shell mounted and shares one prefetch key with Up Next', () => {
  const shell = read('src/components/dashboard/DashboardShell.tsx');
  const boundary = read('src/components/layout/PageRouteBoundary.tsx');
  const next = read('src/components/dashboard/home/DashboardCoPilot.tsx');
  assert.match(shell, /prefetchQuery\(dashboardArenaQuery\)/);
  assert.match(shell, /<DashboardRouteBoundary>\{currentOutlet\}/);
  assert.match(boundary, /<Suspense key=\{route\} fallback=\{[\s\S]*role="status" aria-label="Opening page"/);
  assert.match(next, /\.\.\.dashboardArenaQuery/);
  assert.ok(next.indexOf('if (waitingForPublic || waitingForAttempts)') < next.indexOf('Continue practice'));
});

test('dashboard only removes duplicate shortcuts and renders exact wallet values', () => {
  const home = read('src/pages/dashboard/OverviewPage.tsx');
  assert.doesNotMatch(home, /More study tools|Study plan · Progress · Mistake vault/);
  const walletSection = home.slice(home.indexOf('aria-label="Koban balance"'), home.indexOf('</button>', home.indexOf('aria-label="Koban balance"')));
  assert.match(walletSection, /inventoryLoaded && balanceLoaded/);
  assert.match(walletSection, /formatNumber\(kobanBalance\)/);
  assert.doesNotMatch(walletSection, /CountUpNumber/);
});

test('deploys no longer force-refresh good screens and dashboard skips the Commons preload', () => {
  const boot = read('src/main.tsx');
  const index = read('index.html');
  assert.doesNotMatch(boot, /checkForNewerBuild|fetch\(\x60\/version\.json/);
  assert.match(boot, /vite:preloadError[\s\S]*?performCacheBustingReload/);
  const preload = index.slice(index.indexOf('var p = window.location.pathname'), index.indexOf('window.__BOARDLY_EARLY_POSTS__'));
  assert.doesNotMatch(preload, /p === '\/dashboard'/);
  assert.match(preload, /p\.startsWith\('\/dashboard\/commons\/'\)/);
});

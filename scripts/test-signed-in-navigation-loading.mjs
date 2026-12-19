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

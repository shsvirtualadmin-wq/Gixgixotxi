import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (path: string) => fs.readFileSync(`src/${path}`, 'utf8');

test('route transitions retain one shared boundary and never show a temporary hamburger menu', () => {
  const dash = read('components/dashboard/DashboardShell.tsx');
  const dashBoundary = read('components/dashboard/DashboardRouteBoundary.tsx');
  const page = read('components/layout/PageRouteBoundary.tsx');
  const admin = read('components/admin/AdminLayout.tsx');
  assert.match(dash, /<DashboardRouteBoundary>\{currentOutlet\}/);
  assert.doesNotMatch(dash, /DashboardHomeBoundary/);
  assert.match(dashBoundary, /<PageRouteBoundary>\{children\}/);
  assert.match(page, /<Suspense key=\{route\} fallback=\{[\s\S]*role="status" aria-label="Opening page"/);
  assert.match(page, /motion-safe:animate-pulse/);
  assert.doesNotMatch(page, /sectionTitleKeys|key=\{pathname\}/);
  assert.match(admin, /<Suspense fallback=\{<DelayedRoutePlaceholder \/>\}>/);
  assert.doesNotMatch(dashBoundary, /settingsHome|Loading your dashboard|Getting your study tools ready|<nav/);
});

test('route feedback is delayed and accessible but does not occupy a loading screen', () => {
  const cold = read('components/layout/DelayedRoutePlaceholder.tsx');
  const pending = read('components/layout/RouteOpeningStatus.tsx');
  assert.match(cold, /NAVIGATION_FEEDBACK_DELAY_MS = 280/);
  assert.match(cold, /visible &&/);
  assert.match(cold, /className="sr-only"/);
  assert.match(pending, /\}, NAVIGATION_FEEDBACK_DELAY_MS\)/);
  assert.match(pending, /pointer-events-none/);
  assert.doesNotMatch(pending, /Opening page…/);
});

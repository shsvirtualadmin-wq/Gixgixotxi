import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const src = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const app = src('App.tsx');
const layout = src('components/admin/AdminLayout.tsx');

test('cold admin and super admin entry show a status without moving authorization', () => {
  for (const route of ['/admin', '/superadmin']) {
    const start = app.indexOf(`path="${route}"`);
    assert.ok(start >= 0);
    const entry = app.slice(start, app.indexOf('<Route index', start));
    assert.match(entry, /<Suspense fallback=\{<AdminNavigationStatus \/>\}>\s*<AdminGuard(?: requireSuperAdmin)?>\s*<AdminLayout \/>/);
  }
  assert.match(src('components/admin/AdminGuard.tsx'), /decision\.action === 'loading'\) \{\s*return <AdminNavigationStatus/);
  assert.match(src('components/admin/AdminNavigationStatus.tsx'), /role="status"/);
});

test('first mobile tap navigates without speculative requests; delayed cold loads keep the workspace usable', () => {
  assert.doesNotMatch(layout, /onTouchStart|prefetchAdminRouteOnInteraction|prefetchAdminTabData/);
  assert.match(layout, /event\.pointerType === 'mouse' && !locked\) prefetchAdminTabChunk/);
  assert.match(layout, /<Suspense fallback=\{<DelayedRoutePlaceholder \/>\}>\s*<Outlet \/>\s*<RouteMotionMarker \/>/);
  const cold = src('components/layout/DelayedRoutePlaceholder.tsx');
  assert.match(cold,/setTimeout\(\(\) => setVisible\(true\), NAVIGATION_FEEDBACK_DELAY_MS\)/);
  assert.match(cold,/return \(\) => window\.clearTimeout\(timer\)/);
  assert.match(cold,/aria-busy="true"/);
  assert.match(cold,/visible && \([\s\S]*role="status"/);
  assert.match(layout, /<NavLink\s+key=\{item\.to\}\s+to=\{item\.to\}/);
  assert.match(src('styles/adminWorkspace.css'), /\.sa-nav :is\(a, button\) \{ touch-action: manipulation; \}/);
});

test('Commons moderation links in both admin workspaces resolve before the 404', () => {
  const admin = app.slice(app.indexOf('path="/admin"'), app.indexOf('{/* Dedicated /superadmin area */}'));
  const superadmin = app.slice(app.indexOf('path="/superadmin"'), app.indexOf('{/* Single Persistent DashboardShell Layout */}'));
  assert.match(admin, /path="commons" element=\{<AdminCommonsPage \/>\}/);
  assert.match(superadmin, /<AdminGuard requireSuperAdmin>/);
  for (const [workspace, aliases] of [[admin, ['posts']], [superadmin, ['commons', 'posts', 'reviews']]]) {
    const notFound = workspace.indexOf('path="*" element={<NotFoundPage />}');
    assert.ok(notFound > 0);
    for (const alias of aliases) {
      const route = workspace.indexOf('path="' + alias + '" element={<DirectLink to="/admin/commons" />}');
      assert.ok(route >= 0 && route < notFound, alias + ' must resolve to the existing moderation page');
    }
  }
});

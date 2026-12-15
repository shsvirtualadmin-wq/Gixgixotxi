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

test('first mobile tap navigates without speculative requests or stale page content', () => {
  assert.doesNotMatch(layout, /onTouchStart|prefetchAdminRouteOnInteraction|prefetchAdminTabData/);
  assert.match(layout, /event\.pointerType === 'mouse' && !locked\) prefetchAdminTabChunk/);
  assert.match(layout, /<Suspense\s+key=\{location\.pathname\}\s+fallback=\{<AdminNavigationStatus/);
  assert.match(layout, /<NavLink\s+key=\{item\.to\}\s+to=\{item\.to\}/);
  assert.match(src('styles/adminWorkspace.css'), /\.sa-nav :is\(a, button\) \{ touch-action: manipulation; \}/);
});

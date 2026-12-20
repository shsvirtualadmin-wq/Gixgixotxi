import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const repo = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const nav = repo('src/components/dashboard/DashboardBottomNav.tsx');
const more = repo('src/components/dashboard/DashboardMorePanel.tsx');
const css = repo('src/components/dashboard/quickMenu.css');

test('the signed-in student dock uses More without replacing the hamburger trigger', () => {
  assert.match(nav, /const useDashboardMore = isAuthenticated && !isGuest/);
  assert.match(nav, /useDashboardMore \? t\('nav.more'\) : t\('nav.menu'\)/);
  assert.doesNotMatch(nav, /withinDashboard/);
  assert.match(nav, /<Menu size=\{22\} strokeWidth=\{2\}/);
  assert.match(nav, /dialog.showModal\(\);\s+setQuickOpen\(true\)/);
  assert.match(repo('src/components/layout/AppLayout.tsx'), /<DashboardBottomNav \/>/);
});

test('More preserves routes, including the Arena mock tab, alongside its tools disclosure', () => {
  for (const href of ['/profile', '/dashboard/arena?tab=mock-exams', '/practice', '/study-material', '/formulas', '/bookmarks', '/leaderboard', '/rewards', '/settings']) {
    assert.ok(more.includes(href), href);
  }
  assert.match(more, /aria-expanded=\{toolsOpen\} aria-controls=\{toolsId\}/);
  assert.match(more, /toolsContent.current.inert = !toolsOpen/);
  assert.match(css, /grid-template-rows 360ms var\(--boardly-dashboard-glide\)/);
  assert.match(nav, /onNavigate=\{finishQuickMenuClose\}/);
});

test('motion stays on selected dashboard surfaces and honors reduced motion', () => {
  assert.match(css, /body:has\(\[data-boardly-dashboard-motion="true"\]\) \[data-boardly-dashboard-sheet\]/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*dashboard-more-sheet\[open\] \{ animation: none/);
  assert.match(css, /dashboard-more-sheet\[open\]\[data-closing="true"\]/);
  assert.match(nav, /prefersReducedMotion\(dockRef\.current\)/);
  assert.match(nav, /onCancel=\{event =>/);
});

test('the dashboard grip tracks the pointer and continues the exit at the release position', () => {
  assert.match(more, /setPointerCapture\(event.pointerId\)/);
  assert.match(more, /onLostPointerCapture=/);
  assert.match(more, /onClose\(offset\)/);
  assert.doesNotMatch(more, /<X\b/);
  assert.match(css, /touch-action: none/);
  assert.match(css, /from \{ translate: 0 var\(--boardly-menu-dismiss-from,0px\); \}/);
});

test('profile routes render no dock or dialog and reserve no dock space', () => {
  assert.match(nav, /const isProfileScreen = isStudentProfileRoute\(location.pathname\)/);
  assert.match(nav, /if \(isProfileScreen\) return null;\s*const navBarElement/);
  assert.match(repo('src/components/dashboard/DashboardShell.tsx'), /hideBottomNavSpace = isProfileRoute \|\|/);
  assert.match(repo('src/components/layout/AppLayout.tsx'), /hasDockedBottomNav = !isProfileRoute &&/);
});

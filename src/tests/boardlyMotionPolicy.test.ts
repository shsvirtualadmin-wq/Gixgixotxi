import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const marker = readFileSync(new URL('../components/layout/RouteMotion.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../styles/motion.css', import.meta.url), 'utf8');

test('route motion stays on the heading and one supporting item, not the route shell', () => {
  assert.match(marker, /previous\?\.pathname === pathname/);
  assert.match(marker, /document\.hidden/);
  assert.match(marker, /targets\.push\(heading\)/);
  assert.match(marker, /targets\.push\(lead\)/);
  assert.match(marker, /target\.dataset\.boardlyRouteEnter = phase/);
  assert.doesNotMatch(marker, /region\.dataset\.boardlyRouteEnter|getBoundingClientRect|offsetHeight|requestAnimationFrame/);
});

test('new motion respects reduced motion and smooth mode and uses bounded effects', () => {
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\)/);
  assert.match(css, /html:not\(\.smooth-mode, \[data-smooth-mode="true"\], \.low-fx, \[data-low-fx="true"\]\)/);
  assert.match(css, /--boardly-motion-route: 185ms/);
  assert.match(css, /boardly-motion-switch-thumb\s*\{\s*transition: transform/);
  assert.doesNotMatch(css, /animation:[^;]*infinite|will-change:|backdrop-filter:/);
});

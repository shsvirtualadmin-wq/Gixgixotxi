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

const hook = readFileSync(new URL('../hooks/useBoardlyMotion.ts', import.meta.url), 'utf8');

test('motion follows both system and Boardly performance preferences', () => {
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\)/);
  assert.match(hook, /prefers-reduced-motion: reduce/);
  assert.match(hook, /!media\.matches/);
  assert.match(hook, /!root\.matches\('\.smooth-mode, \[data-smooth-mode="true"\], \.low-fx, \[data-low-fx="true"\]'\)/);
  assert.match(hook, /preferences\.observe\(root/);
  assert.match(hook, /root\.removeAttribute\("data-bm-enabled"\)/);
  assert.match(css, /html:not\(\[data-bm-enabled\]\) \.bm-answer\[aria-hidden="true"\]/);
  assert.match(css, /boardly-motion-switch-thumb\s*\{\s*transition: transform/);
  assert.doesNotMatch(css, /will-change:/);
});

test('route transitions stay bounded and optional loops are explicitly scoped', () => {
  const durations = [...css.matchAll(/--boardly-motion-route:\s*(\d+)ms/g)];
  assert.ok(durations.length > 0);
  for (const [, duration] of durations) assert.ok(+duration >= 300 && +duration <= 700);
  for (const match of css.matchAll(/animation:[^;]*infinite/g)) {
    assert.match(match[0], /^animation: bm-(bob|sweep|spin) 9\.6s /);
    const block = css.slice(0, match.index).split('@media (prefers-reduced-motion: no-preference)').at(-1);
    assert.ok(block?.includes(':where(html[data-bm-enabled])'));
  }
  assert.doesNotMatch(hook + css, /bm-progress/);
});

test('touch devices receive lightweight, consistent scroll reveals', () => {
  assert.match(hook, /stop = lite \? installTouchMotion\(\) : installMotion\(\)/);
  assert.match(hook, /function installTouchMotion\(\)/);
  const touch = hook.slice(hook.indexOf('function installTouchMotion()'), hook.indexOf('function installMotion()'));
  assert.match(touch, /el\.animate\(\[\{ opacity: 0\.82 \}, \{ opacity: 1 \}\]/);
  assert.match(touch, /duration: 200/);
  assert.doesNotMatch(touch, /translate|transform:/, 'Touch targets never shift under a finger');
  assert.match(touch, /active\.size >= maxTouchAnimations/);
  assert.match(touch, /animation\.onfinish = animation\.oncancel/);
  assert.match(touch, /observer\.unobserve\(el\)/);
  assert.match(touch, /observer\.disconnect\(\)/);
});


test('touch mutations inside an outer card do not trigger redundant nested-card scans', () => {
  const touch = hook.slice(hook.indexOf('function installTouchMotion()'), hook.indexOf('function installMotion()'));
  const scan = touch.slice(touch.indexOf('function scan(node: Node)'), touch.indexOf('scan(document.body)'));
  assert.match(scan, /if \(node\.parentElement\?\.closest\(selector\)\) return/);
  assert.match(scan, /if \(node\.matches\(selector\)\) return/);
  assert.match(scan, /node\.querySelectorAll<HTMLElement>\(selector\)\.forEach\(visit\)/);
});

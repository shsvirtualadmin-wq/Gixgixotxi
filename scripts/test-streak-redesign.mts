import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const file = (name: string) => readFileSync(new URL(`../src/pages/dashboard/${name}`, import.meta.url), 'utf8');
const page = file('StreaksPage.tsx');
const css = file('streakPageLayout.css');

test('shared compact Boardly logo is used instead of drawn text', () => {
  assert.match(page, /import \{ Logo \} from '@\/components\/ui\/Logo'/);
  assert.match(page, /<Logo size=\{24\} compact/);
  assert.match(page, /const STREAK_ROUTE = '\/dashboard\/streaks'/);
});

test('motion is short, only celebrates an actual counted event and respects motion preferences', () => {
  assert.match(page, /if \(event\.dayJustCounted && todayKey\) setCountedDay/);
  assert.match(page, /countedDay\?\.uid === uid && countedDay\?\.day === snap\.todayKey/);
  assert.match(css, /animation: stx-arrive \.24s/);
  assert.match(css, /animation: stx-day-counted \.3s/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*animation:none/);
  assert.match(css, /data-smooth-mode="true"[^\n]*animation:none/);
  assert.doesNotMatch(css, /animation[^;]*infinite/);
});

test('guest rendering is gated and real activity stays scoped to the current account', () => {
  assert.match(page, /return subscribeUserStreak\(uid, \(value\) => setAccountSnap\(\{ uid, value \}\)\)/);
  assert.match(page, /authenticated && accountSnap\?\.uid === uid/);
  assert.match(page, /openSignInModal\('start your streak', STREAK_ROUTE\)/);
  assert.match(page, /<time dateTime=\{key\} title=/);
});

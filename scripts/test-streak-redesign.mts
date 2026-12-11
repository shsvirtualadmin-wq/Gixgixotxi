import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const file = (name: string) => readFileSync(new URL(`../src/pages/dashboard/${name}`, import.meta.url), 'utf8');
const page = file('StreaksPage.tsx');
const css = file('streakPageLayout.css');

test('streak header shows the back button and title without duplicating dashboard branding', () => {
  const header = page.match(/<header className="stx-header">([\s\S]*?)<\/header>/)?.[1] ?? '';
  assert.match(header, /aria-label="Back"/);
  assert.match(header, /<h1>Study streak<\/h1>/);
  assert.doesNotMatch(header, /Logo|Boardly/i);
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

test('reference artwork is bounded, pausable and separate from streak data', () => {
  assert.match(page, /Resume flame animation/);
  assert.match(page, /Replay flame animation/);
  assert.match(css, /stx-flame-breathe 2\.5s ease-in-out 4/);
  assert.match(css, /animation-play-state:paused/);
  assert.doesNotMatch(page, /demo-only|Reset demo|localStorage|trackStreak\(/);
});

test('education-themed labels only decorate the established milestone thresholds', () => {
  for (const [days, label] of [[3,'First Steps'],[7,'Momentum'],[14,'Focused Learner'],[30,'Academic Achiever'],[60,'Knowledge Seeker'],[100,'Centurion Scholar'],[365,'Boardly Legend']]) {
    assert.ok(page.includes(`${days}: '${label}'`));
  }
  assert.match(page, /snap\.state\.unlocked\.includes\(m\.days\)/);
  assert.match(page, /key=\{m\.days\}/);
  assert.match(page, /selectedDate = calendar\.find\(/);
  assert.match(page, /setSelectedDay\(\(previous\)/);
});

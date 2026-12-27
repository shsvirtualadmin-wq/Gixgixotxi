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
  // Only decorative flame animation may loop. A counted-day celebration
  // must remain finite and tied exclusively to the confirmed activity.
  const looping = [...css.matchAll(/([^{}]+)\{[^{}]*animation:[^;{}]*infinite[^{}]*\}/g)].map(m => m[1].trim());
  assert.deepEqual(looping, ['.stx-fire', '.stx-ember']);
});

test('guest rendering is gated and real activity stays scoped to the current account', () => {
  assert.match(page, /return subscribeUserStreak\(uid, \(value\) => setAccountSnap\(\{ uid, value \}\)\)/);
  assert.match(page, /authenticated && accountSnap\?\.uid === uid/);
  assert.match(page, /openSignInModal\('start your streak', STREAK_ROUTE\)/);
  assert.match(page, /<time dateTime=\{key\} title=/);
});

test('reference artwork is bounded in size, respects motion preferences and cannot alter streak data', () => {
  const flame = page.slice(page.indexOf('function PixelFlame()'),page.indexOf('\n}',page.indexOf('function PixelFlame()'))+2);
  assert.match(flame, /<svg className="stx-flame"[^>]*aria-hidden="true" focusable="false"/);
  assert.match(flame, /className="stx-fire"/);
  assert.match(flame, /className="stx-ember"/);
  assert.doesNotMatch(flame, /useEffect|useState|onClick|trackStreak|localStorage|fetch\(/);
  assert.match(css, /\.stx-hero-art \.stx-flame\s*\{[^}]*max-block-size:205px/);
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\s*\{\s*\.stx-hero-art :is\(\.stx-fire,\.stx-ember\) \{ animation:none; \}/);
  assert.match(css, /data-smooth-mode="true"[^\n]*\.stx-hero-art :is\(\.stx-fire,\.stx-ember\) \{ animation:none; \}/);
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

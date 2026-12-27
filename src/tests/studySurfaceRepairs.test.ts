import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { applyWingmateNudgeResult, canNudgeWingmate, keepNewerWingmateCooldown, parseWingmateAction } from '../lib/wingmateCooldown';
import { postingName, profilePostTags } from '../lib/profilePostPresentation';

const dayMs = 24 * 60 * 60 * 1000;
const serverNudge = Date.UTC(2026, 11, 8, 5);
const initial = { canNudge: true, lastNudgedAtMs: null, uid: 'demo-wingmate' } as {
  canNudge: boolean;
  lastNudgedAtMs: number | null;
  uid: string;
  nextAvailableAtMs?: number;
};

test('a nudge rejected on cooldown preserves server time and disables the stale button until it expires', () => {
  const result = parseWingmateAction({
    ok: false, code: 'NUDGE_COOLDOWN', error: 'Cooldown active',
    lastNudgedAtMs: serverNudge, nextAvailableAtMs: serverNudge + dayMs,
  }, false, 'nudge', initial.uid);
  const refreshed = applyWingmateNudgeResult(initial, result, serverNudge + 1_000);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'Cooldown active');
  assert.equal(refreshed.lastNudgedAtMs, serverNudge);
  assert.equal(canNudgeWingmate(refreshed, serverNudge + dayMs - 1), false);
  assert.equal(canNudgeWingmate(refreshed, serverNudge + dayMs), true);
  assert.equal(refreshed.uid, initial.uid);
});

test('a successful nudge uses the server timestamp and unrelated failures do not disable it', () => {
  const response = parseWingmateAction({ ok: true, lastNudgedAtMs: serverNudge, canNudge: false }, true, 'nudge', initial.uid);
  const locked = applyWingmateNudgeResult(initial, response, serverNudge + 5_000);
  assert.equal(locked.lastNudgedAtMs, serverNudge);
  assert.equal(locked.nextAvailableAtMs, serverNudge + dayMs);
  assert.strictEqual(applyWingmateNudgeResult(initial, parseWingmateAction({ ok: false }, false, 'nudge', initial.uid), serverNudge), initial);
  assert.equal(parseWingmateAction({ message: 'Not an acknowledgement' }, true, 'cheer', initial.uid).ok, false);
});

test('study-material authors use the public display name before old aliases', () => {
  assert.equal(postingName({ display_name: ' Updated Display ', displayName: 'Old Display', nickname: 'Old alias' }, 'Fallback'), 'Updated Display');
  assert.equal(postingName({ display_name: ' ', displayName: null, nickname: 'Alias' }, 'Fallback'), 'Alias');
  assert.equal(postingName(null, ' '), 'Student');
});

test('profile posts retain useful tags across old and new response formats', () => {
  assert.deepEqual(profilePostTags(undefined, '["physics",null,"  optics  "]'), ['physics', 'optics']);
  assert.deepEqual(profilePostTags(['chemistry', '  '], '["older"]'), ['chemistry']);
  assert.deepEqual(profilePostTags(null, '{not-json}'), []);
});

test('intro poster uses existing branded video asset with accessible controls and shell controls set real inert attributes', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const intro = read('../components/intro/HomeIntroSlot.tsx');
  assert.match(intro, /poster="\/boardly-physics-60\.webp"/);
  assert.match(intro, /aria-label="Boardly walkthrough/);
  assert.match(intro, /playsInline muted controls loop preload="none"/);
  assert.match(intro, /!visible \|\| \(prefersReducedMotion && !resume\.current\)/);
  assert.match(read('../components/layout/AppLayout.tsx'), /toggleAttribute\('inert', isMenuOpen\)/);
  assert.match(read('../components/dashboard/DashboardBottomNav.tsx'), /toggleAttribute\('inert', shouldHideBottomNav\)/);
});


test('an older refresh cannot erase the last completed nudge', () => {
  const newer = { ...initial, lastNudgedAtMs: serverNudge, nextAvailableAtMs: serverNudge + dayMs, canNudge: false };
  assert.deepEqual(keepNewerWingmateCooldown(newer, initial), newer);
  const later = { ...initial, lastNudgedAtMs: serverNudge + dayMs };
  assert.strictEqual(keepNewerWingmateCooldown(newer, later), later);
});

test('Wingmates shows only the current account and ignores a superseded fetch', () => {
  const page = readFileSync(new URL('../pages/RewardsPage.tsx', import.meta.url), 'utf8');
  assert.match(page, /wingmateFeed\?\.uid === user\.uid && !isGuestAccount/);
  assert.match(page, /wingmateViewerUid\.current === uid && wingmateLoadVersion\.current === version/);
  assert.match(page, /prev\?\.uid === viewerUid \? \{/);
});

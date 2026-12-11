import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveProfileMediaAccess } from '../src/lib/profileMediaAccess.ts';

const base = { ownRegisteredProfile: true, liveTier: 'free' as const, liveLoaded: true, verified: null, failed: false };
const max = { effectiveTier: 'max' as const, trial: null, serverNowMs: 1_000, entitlementExpiresAtMs: 2_000 };
test('the verified Max plan unlocks both uploads despite the profile reporting Free', () => {
  assert.deepEqual(resolveProfileMediaAccess({ ...base, verified: max }), { tier: 'max', state: 'available' });
});
test('the normal live paid plan does not depend on the additional check', () => {
  assert.equal(resolveProfileMediaAccess({ ...base, liveTier: 'max', failed: true }).state, 'available');
});
test('a fresh Max trial unlocks media but an expired Max trial does not', () => {
  const trial = { tier: 'max' as const, active: true, expiresAt: 1_100 };
  assert.equal(resolveProfileMediaAccess({ ...base, verified: { ...max, trial } }).state, 'available');
  assert.equal(resolveProfileMediaAccess({ ...base, verified: { ...max, trial: { ...trial, expiresAt: 999 } } }).state, 'locked');
});
test('guests and other profiles cannot use the signed-in plan result', () => {
  assert.equal(resolveProfileMediaAccess({ ...base, ownRegisteredProfile: false, verified: max }).state, 'locked');
});
test('loading and failed checks do not produce a false upgrade prompt', () => {
  assert.equal(resolveProfileMediaAccess(base).state, 'checking');
  assert.equal(resolveProfileMediaAccess({ ...base, verified: max, failed: true }).state, 'unavailable');
});
test('verified Free and expired Max remain locked', () => {
  assert.equal(resolveProfileMediaAccess({ ...base, verified: { ...max, effectiveTier: 'free' } }).state, 'locked');
  assert.equal(resolveProfileMediaAccess({ ...base, verified: { ...max, entitlementExpiresAtMs: 999 } }).state, 'locked');
});

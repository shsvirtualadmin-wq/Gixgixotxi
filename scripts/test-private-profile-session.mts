import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolvePrivateProfileState } from '../src/utils/profileSessionState.ts';

test('the own-profile route waits while the signed-in identity is restoring', () => {
  assert.deepEqual(resolvePrivateProfileState('loading', null, false), { kind: 'restoring' });
  assert.deepEqual(resolvePrivateProfileState('loading', 'stale-id', false), { kind: 'restoring' });
  assert.deepEqual(resolvePrivateProfileState('authenticated', null, true), { kind: 'restoring' });
  assert.deepEqual(resolvePrivateProfileState('authenticated', 'actual-id', true), { kind: 'ready', uid: 'actual-id' });
});
test('no session, stale cached sign-in or a missing signed-in UID never load private profile data', () => {
  assert.deepEqual(resolvePrivateProfileState('unauthenticated', null, false), { kind: 'sign-in' });
  assert.deepEqual(resolvePrivateProfileState('unauthenticated', 'stale-id', false), { kind: 'sign-in' });
  assert.deepEqual(resolvePrivateProfileState('authenticated', null, false), { kind: 'sign-in' });
});

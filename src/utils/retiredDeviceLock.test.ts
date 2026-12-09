import test from 'node:test';
import assert from 'node:assert/strict';
import { hasRetiredDeviceLock, retireDeviceLockSession } from './retiredDeviceLock';

test('only the profile with the old enabled local lock needs a fresh sign-in', async () => {
  const locked = 'boardly_device_unlock_v1_locked';
  const disabled = 'boardly_device_unlock_v1_disabled';
  const entries = new Map([[locked, '{"enabled":true,"credentialId":"old"}'], [disabled, '{"enabled":false}']]);
  const storage = { getItem: (key: string) => entries.get(key) ?? null, removeItem: (key: string) => { entries.delete(key); } };
  assert.equal(hasRetiredDeviceLock('unrelated', storage), false);
  assert.equal(hasRetiredDeviceLock('disabled', storage), false);
  assert.equal(hasRetiredDeviceLock('locked', storage), true);
  await assert.rejects(retireDeviceLockSession('locked', storage, async () => { throw new Error('retry'); }));
  assert.equal(hasRetiredDeviceLock('locked', storage), true);
  await retireDeviceLockSession('locked', storage, async () => { assert.equal(entries.has(locked), true); });
  assert.equal(hasRetiredDeviceLock('locked', storage), false);
  assert.equal(entries.has(disabled), true);
});

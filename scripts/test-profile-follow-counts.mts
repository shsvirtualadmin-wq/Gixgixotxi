import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadProfileFollowCounts } from '../src/utils/profileFollowCounts.ts';

test('followers appear without waiting for following', async () => {
  const following = Promise.withResolvers<number>();
  const visible: Array<[string, number]> = [];
  const ready = Promise.withResolvers<void>();
  const all = loadProfileFollowCounts(
    (direction) => direction === 'followers' ? Promise.resolve(7) : following.promise,
    (direction, count) => { visible.push([direction, count]); ready.resolve(); },
  );
  await ready.promise;
  assert.deepEqual(visible, [['followers', 7]]);
  following.resolve(4);
  assert.deepEqual(await all, {followersCount:7, followingCount:4});
});

test('a failed direction does not discard the other count', async () => {
  const visible: Array<[string, number]> = [];
  await assert.rejects(loadProfileFollowCounts(
    async (direction) => {
      if (direction === 'following') throw new Error('following unavailable');
      return 0;
    },
    (direction, count) => visible.push([direction, count]),
  ), /following unavailable/);
  assert.deepEqual(visible, [['followers', 0]]);
});

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { build } from 'esbuild';

test('a bounded feed read does not shrink broader following lists', async () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  const values = new Map();
  const requestedLimits = [];
  let delayNextQuery;
  globalThis.window = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
  };
  globalThis.fetch = async () => { throw new Error('Offline API fixture'); };
  globalThis.followCacheFixture = async (clauses) => {
    const size = clauses.find((clause) => clause[0] === 'limit')[1];
    requestedLimits.push(size);
    if (delayNextQuery) {
      const hold = delayNextQuery;
      delayNextQuery = undefined;
      await hold;
    }
    return { docs: Array.from({ length: Math.min(240, size) }, (_, i) => ({
      data: () => ({ followingId: `tutor-${i}` }),
    })) };
  };

  try {
    const { outputFiles } = await build({
      entryPoints: ['src/services/followService.ts'],
      bundle: true, write: false, format: 'esm', platform: 'node',
      plugins: [{
        name: 'follow-cache-fixture',
        setup(plugin) {
          const replacements = {
            'firebase/firestore': `
              const noop = () => {};
              export const collection = (...args) => args, doc = collection;
              export const getDocFromServer = async () => ({exists: () => true, data: () => ({ followersCount: 4, followingCount: 8 })}), increment = (n) => n, getDoc = noop, runTransaction = noop, serverTimestamp = noop;
              export const startAfter = x => x; export const query = (...args) => args, where = (...args) => ['where', ...args], limit = (n) => ['limit', n];
              export const getDocs = (query) => globalThis.followCacheFixture(query);
              export const getDocsFromServer = getDocs;
            `,
            '@/lib/firebase': 'export const auth = { currentUser: null }; export const db = {};',
            '@/services/notificationService': 'export const notifyUserOfNewFollower = () => {}; export const updateNotificationStoreFollowingIds = () => {};',
            '@/services/publicProfileService': 'export const getPublicProfiles = () => []; export const invalidatePublicProfileCache = () => {};',
            '@/components/ui/BoardlyAvatar': 'export const resolveCosmeticItemId = () => null;',
            '@/lib/userMedia': 'export const sanitizeCustomMediaUrl = (x) => x;',
          };
          plugin.onResolve({ filter: /^(firebase\/firestore|@\/(lib\/(firebase|userMedia)|services\/(notificationService|publicProfileService)|components\/ui\/BoardlyAvatar))$/ },
            ({ path }) => ({ path, namespace: 'follow-cache-fixture' }));
          plugin.onLoad({ filter: /.*/, namespace: 'follow-cache-fixture' }, ({ path }) => ({
            contents: replacements[path],
          }));
        },
      }],
    });
    const service = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
    const { getFollowingIds, getCachedFollowingIds, getCanonicalFollowList, invalidateFollowCache } = service;

    assert.equal((await getFollowingIds('student', 200, { forceRefresh: true })).length, 200);
    assert.equal((await getFollowingIds('student')).length, 240);
    assert.deepEqual(requestedLimits, [200, 500]);
    assert.equal(getCachedFollowingIds('student').length, 240);
    assert.equal((await getFollowingIds('student', 200, { forceRefresh: true })).length, 200);
    assert.equal(getCachedFollowingIds('student').length, 240);
    assert.equal((await getCanonicalFollowList('student', 'following', 25, { forceRefresh: true })).total, 25);
    assert.equal(getCachedFollowingIds('student').length, 240);

    let resume;
    delayNextQuery = new Promise((resolve) => { resume = resolve; });
    const priorRefresh = getCanonicalFollowList('student', 'following', 500, { forceRefresh: true });
    await setImmediate();
    invalidateFollowCache('student');
    assert.equal(getCachedFollowingIds('student'), null, 'an invalidated disk copy cannot reappear');
    resume();
    await priorRefresh;
    assert.equal(getCachedFollowingIds('student'), null, 'an old response cannot recreate an invalidated cache');
    assert.deepEqual(await service.getFollowCounts('student'), { followersCount: 4, followingCount: 8 });
    // A stale public zero must not hide the member returned by D1 when Firestore stalls.
    globalThis.followCacheFixture = () => new Promise(() => {});
    globalThis.fetch = async () => new globalThis.Response(JSON.stringify({
      success: true, followingIds: ['real-member'], following: [{ uid: 'real-member', displayName: 'Real Member' }],
      hasMore: false,
    }));
    const started = globalThis.performance.now();
    const page = await service.readMemberPage('student', 'following', { offset: 0 }, new globalThis.AbortController().signal);
    assert.deepEqual(page.ids, ['real-member']);
    assert.equal(page.partial, true);
    assert.equal(page.exactTotal, null);
    assert.ok(globalThis.performance.now() - started < 7000, 'do not hit the whole-profile timeout');

  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
    delete globalThis.followCacheFixture;
  }
});

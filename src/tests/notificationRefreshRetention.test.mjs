import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { URL } from 'node:url';
import { build } from 'esbuild';

test('failed following reads and filter changes never delete saved notifications', async () => {
  const originalFetch = globalThis.fetch;
  const deletes = [];
  const requests = [];
  const listeners = [];
  globalThis.notifyRetention = { deletes, listeners };
  globalThis.fetch = async (raw) => {
    const url = new URL(raw, 'https://test.invalid');
    requests.push(url);
    return globalThis.Response.json({
      notifications: url.pathname === '/api/notifications'
        ? [{ id: 'exam-post-d1', authorId: 'tutor', type: 'following_post', title: 'Revision workshop', message: 'Now open to students', postId: 'exam-post' }]
        : undefined,
    });
  };

  const savedPost = {
    id: 'exam-post-firestore',
    data: () => ({
      authorId: 'tutor', type: 'following_post', title: 'Revision workshop',
      message: 'Now open to students', postId: 'exam-post', read: true,
    }),
  };
  let service;
  try {
    const { outputFiles } = await build({
      entryPoints: ['src/services/notificationService.ts'],
      bundle: true, write: false, format: 'esm', platform: 'node',
      plugins: [{
        name: 'test-retention-adapters',
        setup(plugin) {
          const sources = {
            '@/lib/firebase': 'export const auth = { currentUser: null }; export const db = {};',
              '@/lib/api': 'export const getStoredGuestSessionToken = () => null;',
            '@/components/ui/BoardlyAvatar': 'export const resolveCosmeticItemId = () => null;',
            'firebase/firestore': `
              const noop = () => {};
              export const doc = (...p) => p.slice(1), collection = doc;
              export const query = (...p) => p, where = noop, limit = noop, orderBy = noop, startAfter = noop;
              export const addDoc = noop, setDoc = noop, updateDoc = noop, serverTimestamp = noop, writeBatch = noop;
              export const deleteDoc = async (ref) => { globalThis.notifyRetention.deletes.push(ref); };
              export const getDocs = async ([path]) => {
                if (path.includes('following') || path[0] === 'follows') throw new Error('offline');
                return { docs: [] };
              };
              export const getDoc = async () => ({ exists: () => true, data: () => ({ welcomed: true }) });
              export const onSnapshot = (_q, next) => { globalThis.notifyRetention.listeners.push(next); return noop; };
            `,
          };
          plugin.onResolve({ filter: /^(firebase\/firestore|@\/lib\/firebase|@\/lib\/api|@\/components\/ui\/BoardlyAvatar)$/ },
            ({ path }) => ({ path, namespace: 'retention-test' }));
          plugin.onLoad({ filter: /.*/, namespace: 'retention-test' },
            ({ path }) => ({ contents: sources[path] }));
        },
      }],
    });
    service = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
    const stop = service.subscribeToNotificationStore('student', () => {});
    listeners[0]({ docs: [savedPost] });
    await service.syncUserNotificationsStore('student');
    await setImmediate();
    const owned = () => service.getNotificationStoreSnapshot('student');
    assert.equal(owned().followingLoaded, false);
    assert.ok(requests.some((url) => url.pathname === '/api/notifications'));
    assert.equal(requests.find((url) => url.pathname === '/api/notifications').searchParams.has('followingKnown'), false);
    assert.equal(requests.some((url) => url.pathname.endsWith('/cleanup-unfollowed')), false);
    assert.deepEqual(deletes, []);

    service.updateNotificationStoreFollowingIds('student', ['tutor']);
    const isPost = (notice) => notice.postId === 'exam-post';
    assert.equal(owned().notifications.filter(isPost).length, 1);
    assert.equal(owned().notifications.find(isPost).read, true, 'a read duplicate preserves read status');
    service.updateNotificationStoreFollowingIds('student', [], 'tutor');
    assert.equal(owned().notifications.some(isPost), false);
    listeners[0]({ docs: [savedPost, { ...savedPost, id: 'duplicate' }] });
    service.updateNotificationStoreFollowingIds('student', ['tutor']);
    assert.equal(owned().notifications.filter(isPost).length, 1);
    assert.deepEqual(deletes, []);
    stop();
  } finally {
    service?.teardownNotificationStore();
    globalThis.fetch = originalFetch;
    delete globalThis.notifyRetention;
  }
});

test('older clients can no longer trigger notification or follow cleanup from an inbox refresh', async () => {
  const standalone = await readFile('src/server/cloudflarePostsAndAuthRouter.ts', 'utf8');
  const worker = await readFile('cloudflare/worker.ts', 'utf8');
  const get = standalone.slice(standalone.indexOf("app.get('/api/notifications'"),
    standalone.indexOf("app.post('/api/notifications/cleanup-unfollowed'"));
  assert.ok(get.includes("app.get('/api/notifications'"));
  assert.doesNotMatch(get, /saveD1Store|store\.follows\.push/);
  const compat = worker.slice(worker.indexOf("if (nSub === '/cleanup-unfollowed'"),
    worker.indexOf("if (nSub === '/' && req.method === 'GET')", worker.indexOf("if (nSub === '/cleanup-unfollowed'")));
  assert.match(compat, /deletedCount: 0/);
  assert.doesNotMatch(compat, /DELETE FROM|\.batch\(/);
});

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { URL } from 'node:url';
import { build } from 'esbuild';

test('notifications, unread counts, and delayed refreshes stay with their account', async () => {
  const originalFetch = globalThis.fetch;
  const pending = new Map();
  const firestoreListeners = [];
  globalThis.notificationTestListeners = firestoreListeners;
  const requests = [];
  globalThis.fetch = async (raw, options) => {
    const url = new URL(raw, 'https://test.invalid');
    requests.push([url.pathname, options?.body]);
    if (url.pathname === '/api/notifications') {
      const id = url.searchParams.get('userId');
      return await new Promise((resolve) => {
        const queue = pending.get(id) ?? [];
        queue.push(resolve);
        pending.set(id, queue);
      });
    }
    return globalThis.Response.json({});
  };

  const tick = () => setImmediate();
  const publish = (uid, title) => {
    const resolve = pending.get(uid)?.shift();
    assert.ok(resolve, `expected queued refresh for ${uid}`);
    resolve(globalThis.Response.json({ notifications: [{ id: `${uid}-notice`, title, type: 'system', createdAtMs: Date.now() }] }));
  };
  const resultsA = [];
  const resultsB = [];
  const badgeB = [];
  let service;
  try {
    const { outputFiles } = await build({
      entryPoints: ['src/services/notificationService.ts'],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      plugins: [
        {
          name: 'test-notification-adapters',
          setup(plugin) {
            const adapters = {
              '@/lib/firebase': 'export const auth = { currentUser: null }; export const db = {};',
              '@/components/ui/BoardlyAvatar': 'export const resolveCosmeticItemId = () => null;',
              'firebase/firestore': `
                const noop = () => {};
                export const collection = (...p) => p, doc = collection, query = collection;
                export const where = noop, orderBy = noop, limit = noop, startAfter = noop;
                export const addDoc = noop, setDoc = noop, updateDoc = noop, deleteDoc = noop;
                export const serverTimestamp = noop, writeBatch = noop;
                export const getDocs = async () => ({ docs: [] });
                export const getDoc = async () => ({ exists: () => true, data: () => ({ welcomed: true }) });
                export const onSnapshot = (_q, next) => { globalThis.notificationTestListeners.push(next); return noop; };
              `,
            };
            plugin.onResolve({ filter: /^(firebase\/firestore|@\/lib\/firebase|@\/components\/ui\/BoardlyAvatar)$/ }, (args) => ({
              path: args.path, namespace: 'notification-test',
            }));
            plugin.onLoad({ filter: /.*/, namespace: 'notification-test' }, (args) => ({
              contents: adapters[args.path],
            }));
          },
        },
      ],
    });
    service = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
    const unsubscribeA = service.subscribeToNotificationStore('student-a', (snap) => resultsA.push(snap));
    await tick();
    publish('student-a', 'First student’s notice');
    await tick();
    assert.equal(service.getNotificationStoreSnapshot('student-a').unreadCount, 2);
    assert.equal(service.getNotificationStoreSnapshot().unreadCount, 0);

    const oldRefresh = service.syncUserNotificationsStore('student-a');
    await tick();
    const unsubscribeB = service.subscribeToNotificationStore('student-b', (snap) => resultsB.push(snap));
    const unsubscribeBadge = service.subscribeToUnreadNotifications('student-b', (count) => badgeB.push(count));
    await tick();
    publish('student-a', 'Stale first student’s notice');
    await oldRefresh;
    assert.equal(service.getNotificationStoreSnapshot('student-b').loading, true);
    assert.deepEqual(service.getNotificationStoreSnapshot('student-b').notifications, []);
    await service.markAllNotificationsAsRead('student-a');
    assert.equal(requests.some(([path]) => path === '/api/notifications/read-all'), false);

    const sharedRefresh = service.syncUserNotificationsStore('student-b');
    await tick();
    assert.equal(pending.get('student-b').length, 1);
    publish('student-b', 'Second student’s notice');
    await sharedRefresh;
    assert.ok(resultsA.every((snap) => snap.userId === 'student-a'));
    assert.ok(resultsB.every((snap) => snap.userId === 'student-b'));
    assert.equal(badgeB.at(-1), 2);
    assert.equal(resultsB.at(-1).notifications.some((item) => item.title.startsWith('Second')), true);

    const beforeLogout = service.syncUserNotificationsStore('student-b');
    await tick();
    service.teardownNotificationStore();
    assert.equal(badgeB.at(-1), 0);
    const unsubscribeNewSession = service.subscribeToNotificationStore('student-b', () => {});
    await tick();
    firestoreListeners[1]({ docs: [{ id: 'old-listener', data: () => ({ title: 'Old listener', type: 'system' }) }] });
    assert.deepEqual(service.getNotificationStoreSnapshot('student-b').notifications, []);
    publish('student-b', 'Stale same-account session');
    await beforeLogout;
    assert.equal(service.getNotificationStoreSnapshot('student-b').loading, true);
    const newSync = service.syncUserNotificationsStore('student-b');
    publish('student-b', 'New session notice');
    await newSync;
    assert.equal(service.getNotificationStoreSnapshot('student-b').notifications.some((item) => item.title.startsWith('New session')), true);
    unsubscribeA();
    unsubscribeB();
    unsubscribeBadge();
    unsubscribeNewSession();
  } finally {
    service?.teardownNotificationStore();
    globalThis.fetch = originalFetch;
    delete globalThis.notificationTestListeners;
  }
});

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { URL } from 'node:url';
import { build } from 'esbuild';

test('notification sessions and historical pages stay with the active account', async () => {
  const originalFetch = globalThis.fetch;
  const pending = new Map();
  const firestoreListeners = [];
  globalThis.notificationTestListeners = firestoreListeners;
  const historyWrites = [];
  const historyQueries = [];
  const histories = ['chat', 'welcome', 'first-visible', 'next-visible'].map((id, i) => ({
    id,
    data: () => ({
      type: i === 0 ? 'new_message' : 'system',
      announcementId: i === 1 ? 'welcome-to-boardly' : undefined,
      title: id,
      createdAt: new Date(Date.UTC(2026, 11, 1, 10 - i)),
    }),
  }));
  globalThis.notificationTestWrite = (ref) => historyWrites.push(ref.at(-1));
  let queryError = false;
  globalThis.notificationTestQuery = (q) => {
    if (q[0]?.[1] !== 'notifications') return { docs: [] };
    const constraints = new Map(q.slice(1).filter(Boolean).map(([name, ...values]) => [name, values]));
    historyQueries.push(constraints);
    if (queryError) throw new Error('temporary offline');
    const cursor = constraints.get('cursor')?.[0];
    const start = cursor ? histories.findIndex((doc) => doc.id === cursor.id) + 1 : 0;
    return { docs: histories.slice(start, start + constraints.get('limit')[0]) };
  };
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
              '@/lib/api': 'export const getStoredGuestSessionToken = () => null;',
              '@/components/ui/BoardlyAvatar': 'export const resolveCosmeticItemId = () => null;',
              'firebase/firestore': `
                const noop = () => {};
                export const collection = (...p) => p, doc = collection, query = collection;
                export const where = (...args) => ['where', ...args], orderBy = (...args) => ['order', ...args];
                export const limit = (n) => ['limit', n], startAfter = (doc) => ['cursor', doc];
                export const addDoc = noop, setDoc = noop, deleteDoc = noop;
                export const updateDoc = async (ref) => { globalThis.notificationTestWrite(ref); };
                export const serverTimestamp = noop, writeBatch = noop;
                export const getDocs = async (q) => globalThis.notificationTestQuery(q);
                export const getDoc = async () => ({ exists: () => true, data: () => ({ welcomed: true }) });
                export const onSnapshot = (_q, next) => { globalThis.notificationTestListeners.push(next); return noop; };
              `,
            };
            plugin.onResolve({ filter: /^(firebase\/firestore|@\/lib\/firebase|@\/lib\/api|@\/components\/ui\/BoardlyAvatar)$/ }, (args) => ({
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
    // Query from a real cursor even when a page contains only excluded rows.
    histories[1].data = () => ({ announcementId: service.WELCOME_ANNOUNCEMENT_ID });
    const firstPagePromise = service.fetchUserNotificationsPage({ userId: 'student-b', pageSize: 2 });
    await tick();
    if (pending.get('student-b')?.length) publish('student-b', 'Unexpected live refresh');
    const firstPage = await firstPagePromise;
    assert.deepEqual(firstPage.notifications, []);
    assert.equal(firstPage.lastDoc.id, 'welcome');
    assert.equal(firstPage.hasMore, true);
    assert.deepEqual(historyQueries.at(-1).get('where'), ['userId', '==', 'student-b']);
    assert.deepEqual(historyQueries.at(-1).get('order'), ['createdAt', 'desc']);

    queryError = true;
    const nextPage = () => service.fetchUserNotificationsPage({ userId: 'student-b', pageSize: 2, lastDoc: firstPage.lastDoc });
    await assert.rejects(nextPage(), /temporary offline/);
    queryError = false;
    const lastPage = await nextPage();
    assert.deepEqual(lastPage.notifications.map((n) => n.id), ['first-visible', 'next-visible']);
    assert.equal(lastPage.hasMore, false, 'an exactly full final page needs no extra fetch');
    await service.markAllNotificationsAsRead('student-b', undefined, undefined, lastPage.notifications.map((n) => n.id));
    assert.deepEqual(historyWrites, ['first-visible', 'next-visible']);
    assert.ok((await nextPage()).notifications.every((n) => n.read));
    unsubscribeA();
    unsubscribeB();
    unsubscribeBadge();
    unsubscribeNewSession();
  } finally {
    service?.teardownNotificationStore();
    globalThis.fetch = originalFetch;
    delete globalThis.notificationTestListeners;
    delete globalThis.notificationTestQuery;
    delete globalThis.notificationTestWrite;
  }
});

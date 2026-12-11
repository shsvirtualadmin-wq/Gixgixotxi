/** Exercise the same Streak subscription used by the dashboard, with synthetic Firebase sessions. */
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import test from 'node:test';

const { outputFiles } = await build({
  entryPoints: ['src/services/boardlyStreakService.ts'],
  bundle: true,
  format: 'esm',
  write: false,
  plugins: [{
    name: 'synthetic-streak-accounts',
    setup(build) {
      build.onResolve({ filter: /^(firebase\/firestore|@\/lib\/firebase|@\/lib\/api)$/ }, args => ({
        path: args.path,
        namespace: 'streak-mock',
      }));
      build.onLoad({ filter: /.*/, namespace: 'streak-mock' }, args => {
        if (args.path === '@/lib/firebase') return { contents:
          'export const auth = globalThis.streakMocks.auth, db = {};' };
        if (args.path === '@/lib/api') return { contents:
          'export const api = { get: (...args) => globalThis.streakMocks.api(...args) };' };
        return { contents: `
          export const doc = (_, ...path) => path;
          export const collection = doc;
          export const onSnapshot = (...args) => globalThis.streakMocks.listen(...args);
          export const getDoc = (...args) => globalThis.streakMocks.read(...args);
          export const getDocFromServer = getDoc;
          export const query = q => q;
          export const limit = () => {};
          export const orderBy = () => {};
          export const documentId = () => {};
          export const getDocs = () => Promise.resolve({forEach() {}});
          export const runTransaction = () => {};
          export const serverTimestamp = () => {};
          export const writeBatch = () => {};
        ` };
      });
    },
  }],
});
globalThis.streakMocks = { auth: { currentUser: null } };
const { subscribeUserStreak, retryUserStreakLoad } =
  await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
const pause = () => new Promise(resolve => setImmediate(resolve));
const permissionDenied = { code: 'permission-denied' };
const saved = {
  exists: () => true,
  data: () => ({ current: 2, best: 4, lostStreak: 0, lastActiveDay: null, tz: 'Asia/Karachi', unlocked: [3] }),
  metadata: { fromCache: false, hasPendingWrites: false },
};
const cacheMiss = { ...saved, exists: () => false, metadata: { fromCache: true, hasPendingWrites: false } };
const run = async (uid, exercise, refreshHook = () => {}, fallback = async () => { throw permissionDenied; }) => {
  const captures = { refreshes: 0, listens: 0, snapshots: [], detachments: 0, reads: 0 };
  globalThis.streakMocks.auth.currentUser = {
    uid,
    getIdToken: async force => {
      assert.equal(force, true);
      captures.refreshes++;
      await refreshHook();
      return 'fixture-token';
    },
  };
  globalThis.streakMocks.read = async () => {
    captures.reads++;
    return { exists: () => false };
  };
  globalThis.streakMocks.api = async (path, opts) => {
    assert.equal(path, '/api/streak-snapshot');
    assert.equal(opts.requireAuth, true);
    return fallback();
  };
  globalThis.streakMocks.listen = (path, _, next, fail) => {
    assert.deepEqual(path, ['users', uid, 'streak', 'state']);
    captures.listens++;
    captures.next = next;
    captures.fail = fail;
    return () => captures.detachments++;
  };
  const unsubscribe = subscribeUserStreak(uid, snap => captures.snapshots.push(snap));
  try {
    await pause();
    await exercise(captures);
  } finally { unsubscribe(); }
};

test('signed-in student recovers from one permission error after refreshing the owner session', async () => {
  await run('student-recovery', async capture => {
    capture.fail(permissionDenied);
    await pause();
    assert.equal(capture.refreshes, 1);
    assert.equal(capture.listens, 2);
    assert.equal(capture.detachments, 1);
    capture.next(saved);
    assert.equal(capture.snapshots.at(-1).state.best, 4);
    assert.equal(capture.snapshots.at(-1).error, null);
  });
});

test('persistent permission error stops after one reconnect and does not invent a streak', async () => {
  await run('student-persistent', async capture => {
    capture.fail(permissionDenied);
    await pause();
    capture.fail(permissionDenied);
    await pause();
    assert.equal(capture.listens, 2);
    assert.equal(capture.snapshots.at(-1).summaryReady, false);
    assert.match(capture.snapshots.at(-1).error, /couldn’t sync/i);
  });
});

test('cache miss does not hydrate a false zero, and manual Retry refreshes the owner session', async () => {
  const uid = 'student-cache-miss';
  await run(uid, async capture => {
    capture.next(cacheMiss);
    await pause();
    assert.equal(capture.reads, 0);
    assert.equal(capture.snapshots.at(-1).summaryReady, false);
    retryUserStreakLoad(uid);
    await pause();
    assert.equal(capture.listens, 2);
    assert.equal(capture.refreshes, 1);
    capture.next(saved);
    assert.equal(capture.snapshots.at(-1).summaryReady, true);
  });
});

test('switching accounts during refresh cannot reopen the previous student listener', async () => {
  await run('student-switch', async capture => {
    capture.fail(permissionDenied);
    await pause();
    assert.equal(capture.refreshes, 1);
    assert.equal(capture.listens, 1);
  }, () => { globalThis.streakMocks.auth.currentUser = { uid: 'other-student' }; });
});


test('persistent direct denial can display actual private snapshot in read-only mode', async () => {
  await run('student-read-only', async capture => {
    capture.fail(permissionDenied);
    await pause();
    capture.fail(permissionDenied);
    await pause();
    assert.equal(capture.snapshots.at(-1).summaryReady, true);
    assert.equal(capture.snapshots.at(-1).readOnly, true);
    assert.equal(capture.snapshots.at(-1).state.best, 4);
    assert.equal(capture.snapshots.at(-1).error, null);
  }, () => {}, async () => ({ state: saved.data(), legacy: null, days: {} }));
});

test('existing verified session can recover saved details if forced token refresh fails', async () => {
  await run('student-refresh-error', async capture => {
    capture.fail(permissionDenied);
    await pause();
    assert.equal(capture.snapshots.at(-1).state.best, 4);
    assert.equal(capture.snapshots.at(-1).readOnly, true);
  }, () => { throw new Error('Network unavailable'); }, async () => ({ state: saved.data(), legacy: null, days: {} }));
});

test('failure to read the legacy profile uses the verified snapshot instead of stopping', async () => {
  await run('student-legacy-failed', async capture => {
    globalThis.streakMocks.read = async () => { throw { code:'unavailable' }; };
    capture.next({ ...saved, exists: () => false });
    await pause();
    assert.equal(capture.snapshots.at(-1).state.best, 4);
    assert.equal(capture.snapshots.at(-1).readOnly, true);
  }, () => {}, async () => ({ state: saved.data(), legacy: null, days: {} }));
});

test('a non-permission streaming failure also uses the verified snapshot', async () => {
  await run('student-stream-failed', async capture => {
    capture.fail({code:'unavailable'});
    await pause();
    assert.equal(capture.snapshots.at(-1).state.best, 4);
    assert.equal(capture.refreshes, 0);
  }, () => {}, async () => ({ state: saved.data(), legacy: null, days: {} }));
});

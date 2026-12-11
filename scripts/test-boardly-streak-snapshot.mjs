import { build } from 'esbuild';
import assert from 'node:assert/strict';
import test from 'node:test';

const { outputFiles } = await build({
  entryPoints: ['functions/api/streak-snapshot.ts'], bundle: true, format: 'esm', platform: 'browser', write: false,
});
const { handleStreakSnapshot } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
const request = (token, query = '', extra = {}) => new Request('https://boardly.cfd/api/streak-snapshot' + query, {
  headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...extra },
});
const db = { prepare: () => ({ bind: () => ({ first: async () => null }) }) };
const opts = reader => ({
  reader,
  tokenVerifierOverride: async auth => auth === 'Bearer owner-token'
    ? { uid: 'test-owner', email: 'test@example.invalid' } : null,
});

test('verified owner can only read their streak path and oldest data is bounded by the reader, never cached', async () => {
  const calls = [];
  const reader = {
    async readStreakDocument(path, fields) {
      calls.push([path, fields]);
      return { current: 3, best: 5 };
    },
    async readRecentStreakDays(uid) {
      calls.push(uid);
      return { '2026-12-10': { mcq: 5, doneCount: 1 } };
    },
  };
  const res = await handleStreakSnapshot(request('owner-token', '', { 'X-User-Id': 'other-student' }), { DB: db }, opts(reader));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  const body = await res.json();
  assert.equal(body.state.best, 5);
  assert.equal(body.days['2026-12-10'].doneCount, 1);
  assert.doesNotMatch(JSON.stringify(body), /test-owner|other-student/);
  assert.equal(calls[0][0], 'users/test-owner/streak/state');
  assert.equal(calls[1], 'test-owner');
});

test('signed-out, guest, forged token, and caller-selected UID cannot reach the streak source', async () => {
  let calls = 0;
  const reader = {
    async readStreakDocument() { calls++; },
    async readRecentStreakDays() { calls++; },
  };
  for (const [input, status] of [[request(), 401], [request('guest_test'), 401], [request('fake'), 401],
    [request('owner-token', '?uid=other-student'), 400]]) {
    const res = await handleStreakSnapshot(input, { DB: db }, opts(reader));
    assert.equal(res.status, status);
    assert.match(res.headers.get('cache-control'), /no-store/);
  }
  assert.equal(calls, 0);
});

test('uncertain reads fail closed; history may be separately unavailable', async () => {
  const unavailable = await handleStreakSnapshot(request('owner-token'), { DB: db }, opts({
    async readStreakDocument() { throw Error('private upstream error'); },
    async readRecentStreakDays() { return {}; },
  }));
  assert.equal(unavailable.status, 503);
  assert.doesNotMatch(await unavailable.text(), /private upstream error/);
  const paths = [];
  const legacy = await handleStreakSnapshot(request('owner-token'), { DB: db }, opts({
    async readStreakDocument(path) {
      paths.push(path);
      return path.endsWith('/state') ? null : { longestStreak: 7 };
    },
    async readRecentStreakDays() { throw Error('unavailable'); },
  }));
  assert.deepEqual(paths, ['users/test-owner/streak/state', 'users/test-owner']);
  assert.deepEqual(await legacy.json(), { state: null, legacy: { longestStreak: 7 }, days: null });
});

test('when no service credentials exist, Firestore REST uses only the verified owner token and requested masks', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    calls.push([url, init.headers.Authorization]);
    assert.equal(url.hostname, 'firestore.googleapis.com');
    assert.equal(init.headers.Authorization, 'Bearer owner-token');
    if (!url.pathname.includes('/users/test-owner/')) throw new Error('Invalid target');
    if (url.pathname.endsWith('/streak/state')) return Response.json({
      name: url.pathname, fields: { current: { integerValue: '2' }, best: { integerValue: '4' },
        email: { stringValue: 'not-a-streak-field@example.invalid' } },
    });
    return Response.json({ documents: [{ name: url.pathname + '/2026-12-10', fields: {
      doneCount: { integerValue: '1' }, note: { integerValue: '1' }, noteIds: { arrayValue: { values: [{ stringValue: 'private-note' }] } },
    }}] });
  });
  const res = await handleStreakSnapshot(request('owner-token'), { DB: db }, {
    tokenVerifierOverride: opts(null).tokenVerifierOverride,
  });
  assert.deepEqual(await res.json(), { state: { current: 2, best: 4 }, legacy: null, days: {
    '2026-12-10': { doneCount: 1, note: 1 }
  } });
  assert.equal(calls.length, 2);
  const history = calls.find(([url]) => url.pathname.endsWith('/streakDays'))[0];
  assert.equal(history.searchParams.get('orderBy'), '__name__ desc');
  assert.equal(history.searchParams.get('pageSize'), '35');
  assert.deepEqual(history.searchParams.getAll('mask.fieldPaths'), ['doubt', 'mcq', 'note', 'doneCount']);
  assert.deepEqual(calls.find(([url]) => url.pathname.endsWith('/streak/state'))[0].searchParams.getAll('mask.fieldPaths'),
    ['current', 'best', 'lostStreak', 'lastActiveDay', 'tz', 'unlocked']);
});


test('no documents plus failed history, or existing activity without totals, never returns a zero snapshot', async () => {
  for (const value of [null, { '2026-12-10': { doneCount: 1 } }]) {
    const res = await handleStreakSnapshot(request('owner-token'), { DB: db }, opts({
      async readStreakDocument() { return null; },
      async readRecentStreakDays() {
        if (value === null) throw Error('missing database');
        return value;
      },
    }));
    assert.equal(res.status, 503);
    assert.doesNotMatch(await res.text(), /"state"|"legacy"/);
  }
  const valid = await handleStreakSnapshot(request('owner-token'), { DB: db }, opts({
    async readStreakDocument() { return null; },
    async readRecentStreakDays() { return {}; },
  }));
  assert.deepEqual(await valid.json(), { state: null, legacy: null, days: {} });
});

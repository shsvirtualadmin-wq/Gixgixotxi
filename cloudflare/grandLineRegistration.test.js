import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { grandLineRegistration } from './grandLineRegistration.js';

const now = 1_850_000_000_000;
const examiner = { uid: 'examiner', role: 'captain' };
const student = { uid: 'student', role: 'student' };
const second = { uid: 'second', role: 'student' };
function fixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(`CREATE TABLE captain_tests(id TEXT PRIMARY KEY,captain_uid TEXT,title TEXT,subject TEXT,
    visibility TEXT,status TEXT,status_mode TEXT,start_at INT,end_at INT,results_finalised INT,question_count INT)`);
  const insert = sql.prepare("INSERT INTO captain_tests VALUES (?, 'examiner', ?, 'Physics', ?, 'published', 'auto', ?, NULL, 0, 20)");
  insert.run('mock1', 'NET Mock', 'public', now + 100000);
  insert.run('mock2', 'Private Mock', 'private', now + 100000);
  const makeStatement = (query, args = []) => {
    const named = Object.fromEntries([...new Set(query.match(/\?[1-9]/g) || [])].map((key) => [`$p${key[1]}`, args[Number(key[1]) - 1]]));
    const call = (op) => {
      const statement = sql.prepare(query.replaceAll(/\?([1-9])/g, '$p$1'));
      return Object.keys(named).length ? statement[op](named) : statement[op]();
    };
    return {
      bind: (...values) => makeStatement(query, values),
      run: async () => call('run'),
      all: async () => ({ results: call('all') }),
      first: async () => call('get') || null,
    };
  };
  const db = { prepare: makeStatement, async batch(statements) { for (const stmt of statements) await stmt.run(); } };
  const hit = ({ actor = student, suffix = '', body, clock = now } = {}) =>
    grandLineRegistration(new Request(`https://boardly.cfd/api/grand-line-registration${suffix}`,
      body ? { method: 'POST', body: JSON.stringify(body) } : {}), db, actor, (result, status = 200) => ({ result, status }), clock);
  return { hit, sql };
}
const settings = '?testId=mock1&view=settings';
const details = '?testId=mock1';
const valid = { enabled: true, opensAt: now - 100, closesAt: now + 50000 };
test('only owning examiner can publish a valid window, and only for public scheduled mocks', async () => {
  const { hit } = fixture();
  for (const actor of [student, { uid: 'someone-else', role: 'captain' }]) {
    assert.equal((await hit({ actor, suffix: settings, body: valid })).status, 403);
  }
  assert.equal((await hit({ actor: null })).status, 401);
  assert.equal((await hit({ actor: { uid: 'guest', isGuest: true } })).status, 401);
  assert.equal((await hit({ actor: examiner, suffix: settings, body: { ...valid, closesAt: now + 200000 } })).status, 400);
  assert.equal((await hit({ actor: examiner, suffix: '?testId=mock2&view=settings', body: valid })).status, 400);
  assert.equal((await hit({ actor: examiner, suffix: settings, body: valid })).status, 200);
  assert.equal((await hit({ actor: examiner, suffix: settings })).result.closesAt, valid.closesAt);
});
test('student reservation is per-user, durable and idempotent; closed signup is rejected', async () => {
  const { hit, sql } = fixture();
  await hit({ actor: examiner, suffix: settings, body: valid });
  assert.equal((await hit()).result.mocks.length, 1);
  for (let i = 0; i < 2; i++) {
    assert.equal((await hit({ suffix: details, body: {} })).result.mock.registered, true);
  }
  assert.equal(sql.prepare('SELECT count(*) AS total FROM grand_line_registrations').get().total, 1);
  assert.equal((await hit()).result.mocks.length, 0);
  assert.equal((await hit({ actor: second })).result.mocks.length, 1);
  assert.equal((await hit({ suffix: details })).result.mock.registered, true);
  assert.equal((await hit({ actor: second, suffix: details, body: {}, clock: valid.closesAt })).status, 409);
  assert.equal((await hit({ actor: second, clock: valid.opensAt - 1 })).result.mocks.length, 0);
});
test('disable, unpublish, and schedule changes immediately remove offers without erasing registrations', async () => {
  const { hit, sql } = fixture();
  await hit({ actor: examiner, suffix: settings, body: valid });
  await hit({ suffix: details, body: {} });
  sql.exec("UPDATE captain_tests SET status='unpublished' WHERE id='mock1'");
  assert.equal((await hit({ actor: second })).result.mocks.length, 0);
  assert.equal((await hit({ actor: second, suffix: details })).result.mock, null);
  sql.exec(`UPDATE captain_tests SET status='published',start_at=${now+10} WHERE id='mock1'`);
  assert.equal((await hit({ actor: second })).result.mocks.length, 0);
  await hit({ actor: examiner, suffix: settings, body: { enabled: false } });
  assert.equal((await hit({ actor: examiner, suffix: settings })).result.opensAt, null);
  assert.equal(sql.prepare('SELECT count(*) AS total FROM grand_line_registrations').get().total, 1);
});

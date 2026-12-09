import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  decideAttemptExit, isScoredPracticeAttempt, prependUniqueAttempt,
} from '../src/utils/practiceAttemptLifecycle.ts';

test('explicit exit only closes an in-progress attempt and repeat confirmation is a no-op', () => {
  assert.equal(decideAttemptExit('in_progress'), 'close');
  assert.equal(decideAttemptExit('in-progress'), 'close');
  assert.equal(decideAttemptExit('abandoned'), 'unchanged');
  for (const bad of [undefined, 'preparing', 'completed']) assert.equal(decideAttemptExit(bad), 'reject');
});

test('local unsubmitted record is unique per original server attempt ID and is not a score', () => {
  const attempt = { id: 'session-id', status: 'abandoned' };
  const history = prependUniqueAttempt([], attempt);
  assert.deepEqual(history, [attempt]);
  assert.strictEqual(prependUniqueAttempt(history, { ...attempt }), history);
  assert.equal(isScoredPracticeAttempt(attempt), false);
  assert.equal(isScoredPracticeAttempt({ ...attempt, score: 0 }), false);
  assert.equal(isScoredPracticeAttempt({ status: 'completed', score: 0 }), true);
});

test('guest exit SQL only closes the matching account snapshot without updating completion counters', () => {
  const source = readFileSync(new URL('../functions/api/auth/[[path]].ts', import.meta.url), 'utf8');
  const sql = source.match(/\u0060(UPDATE guest_accounts SET attempts_json = \?1 WHERE uid = \?2\s+AND COALESCE\(attempts_json, '\[\]'\) = \?3)\u0060/)?.[1];
  assert.ok(sql);
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE guest_accounts (uid TEXT PRIMARY KEY, attempts_json TEXT, tests_completed INTEGER, total_questions_solved INTEGER, streak INTEGER)');
  const start = JSON.stringify([{ id: 'a', status: 'in_progress' }]);
  const abandoned = JSON.stringify([{ id: 'a', status: 'abandoned' }]);
  const insert = db.prepare('INSERT INTO guest_accounts VALUES (?, ?, 3, 20, 5)');
  insert.run('guest_first', start);
  insert.run('guest_second', start);

  const statement = db.prepare(sql);
  const update = (uid: string, expected: string) => statement.run({ '1': abandoned, '2': uid, '3': expected }).changes;
  assert.equal(update('guest_first', start), 1);
  assert.equal(update('guest_first', start), 0);
  assert.equal(update('guest_second', abandoned), 0);
  const first = db.prepare('SELECT * FROM guest_accounts WHERE uid = ?').get('guest_first');
  const second = db.prepare('SELECT * FROM guest_accounts WHERE uid = ?').get('guest_second');
  assert.equal(first?.attempts_json, abandoned);
  assert.equal(second?.attempts_json, start);
  assert.equal(first?.tests_completed, 3);
  assert.equal(first?.total_questions_solved, 20);
  assert.equal(first?.streak, 5);
  db.close();
});

test('dashboard summary and coaching never display an accuracy for an unsubmitted exit', () => {
  const recent = readFileSync(new URL('../src/components/dashboard/RecentAttempts.tsx', import.meta.url), 'utf8');
  const coach = readFileSync(new URL('../src/components/dashboard/BoardlyCoPilotCard.tsx', import.meta.url), 'utf8');
  assert.match(recent, /allAttempts\.filter\(\(a\) => a\.status !== 'abandoned'\)/);
  assert.match(recent, /const pct = a\.status === 'abandoned' \? null/);
  assert.match(coach, /latestAttempt\.status === 'abandoned'\s+\? [^\n]*test\.attemptIncomplete/);
});

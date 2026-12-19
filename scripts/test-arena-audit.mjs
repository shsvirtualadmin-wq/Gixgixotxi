import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ARENA_GLOBAL_LEADERBOARD_SQL, compareArenaAggregates, isRankableArenaScore } from '../cloudflare/arenaLeaderboard.js';
import { isOfficialArenaAnswerKeyAllowed } from '../cloudflare/arenaAnswerKey.js';

test('Arena SQL ranks exact overall accuracy before volume, using all public attempts', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE captain_tests (id TEXT PRIMARY KEY, visibility TEXT);
    CREATE TABLE user_roles (uid TEXT PRIMARY KEY, email TEXT);
    CREATE TABLE test_attempts (id TEXT PRIMARY KEY, test_id TEXT, test_title TEXT, user_uid TEXT,
      user_name TEXT, user_avatar TEXT, score INTEGER, total_questions INTEGER, created_at INTEGER);
    INSERT INTO captain_tests VALUES ('public', 'public'), ('private', 'private');
  `);
  const add = db.prepare("INSERT INTO test_attempts VALUES (?, ?, 'Mock exam', ?, NULL, NULL, ?, ?, ?)");
  add.run('short', 'public', 'short-test', 19, 20, 1);
  add.run('long', 'public', 'long-test', 90, 100, 2);
  add.run('near', 'public', 'near-test', 189, 200, 3);
  add.run('unknown', 'public', 'unknown-score', 120, 0, 4);
  add.run('private', 'private', 'private-score', 100, 100, 5);
  add.run('invalid', 'public', 'invalid-score', 100, 20, 6);
  add.run('known-invalid', 'public', 'short-test', 30, 0, 7);
  add.run('tie', 'public', 'tie-test', 38, 40, 8);
  for (let i = 0; i < 510; i++) add.run(`bulk-${i}`, 'public', 'bulk-test', 9, 10, 10 + i);
  add.run('extra', 'public', 'bulk-test', 0, 10, 520);

  const rows = db.prepare(ARENA_GLOBAL_LEADERBOARD_SQL).all(5);
  const expected = ['tie-test', 'short-test', 'near-test', 'long-test', 'bulk-test'];
  assert.deepEqual(rows.map((row) => row.uid), expected);
  assert.deepEqual([...rows].reverse().sort(compareArenaAggregates).map((row) => row.uid), expected);
  assert.equal(rows[4].testsCompleted, 511);
  assert.equal(rows[4].totalQuestions, 5110);
  assert.equal(rows[2].percentage, 94.5);
  assert.equal(rows[1].updatedAt, 1);
  assert.deepEqual(db.prepare(ARENA_GLOBAL_LEADERBOARD_SQL).all(2).map((row) => row.uid), expected.slice(0, 2));
});

test('legacy records with no reliable denominator do not enter normalized rankings', () => {
  assert.equal(isRankableArenaScore(0, 20), true);
  for (const row of [[0, 0], [null, 20], [30, 20], [10, null], [-1, 20], [1, Infinity]]) {
    assert.equal(isRankableArenaScore(...row), false, row.toString());
  }
});

test('official Arena PDF requires a deliberate request and verified administrator role', () => {
  assert.equal(isOfficialArenaAnswerKeyAllowed(true, true), true);
  for (const value of [false, undefined, 'admin', 'max', 'captain', 1]) {
    assert.equal(isOfficialArenaAnswerKeyAllowed(true, value), false);
  }
  assert.equal(isOfficialArenaAnswerKeyAllowed(false, true), false);
});

test('both student standings views use canonical ranking; official PDFs use the role-checked response', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  assert.match(read('src/pages/dashboard/ArenaDashboardPage.tsx'), /getGrandLineLeaderboard\(15\)/);
  assert.doesNotMatch(read('src/pages/dashboard/ArenaDashboardPage.tsx'), /orderBy\(.*score/);
  assert.match(read('src/pages/GrandLineLeaderboardPage.tsx'), /getGlobalGrandLineTopScorers\(25\)/);
  assert.match(read('cloudflare/worker.js'), /isOfficialArenaAnswerKeyAllowed\(answerKeyRequested, user\.isAdminOrAbove\)/);
  assert.match(read('src/server/cloudflarePostsAndAuthRouter.ts'), /isOfficialArenaAnswerKeyAllowed\(answerKeyRequested, isAdmin\)/);
  assert.match(read('src/utils/testPdfExporter.ts'), /preferAnswerKey === true && attemptResult\?\.isAdminAnswerKey === true/);
  assert.match(read('src/pages/GrandLineTestRunnerPage.tsx'), /downloadDrillResultPdfByTestId\([\s\S]+undefined, resolveStudentProfileName\(\), onProgress, signal, true/);
});

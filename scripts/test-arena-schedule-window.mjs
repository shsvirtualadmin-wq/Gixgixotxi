import assert from 'node:assert/strict';
import test from 'node:test';
import { readArenaScheduleWindow } from '../cloudflare/arenaScheduleWindow.js';
import { arenaDeadline, arenaStatus } from '../cloudflare/arenaSession.js';

const now = Date.parse('2026-12-19T09:30:00Z');
const opens = now + 600_000;
const closes = now + 1_200_000;

test('validates closing date before persistence; no date is still a supported option', () => {
  assert.deepEqual(readArenaScheduleWindow(undefined, now), { ok: true, window: null });
  assert.deepEqual(readArenaScheduleWindow({ startAt: null, endAt: closes }, now), {
    ok: true, window: { startAt: null, endAt: closes },
  });
  assert.deepEqual(readArenaScheduleWindow({ startAt: opens, endAt: null }, now), {
    ok: true, window: { startAt: opens, endAt: null },
  });
  for (const input of [
    null, {}, [], { startAt: opens, endAt: String(closes) },
    { startAt: opens, endAt: opens }, { startAt: opens, endAt: now },
    { startAt: null, endAt: now }, { startAt: null, endAt: Infinity },
  ]) assert.equal(readArenaScheduleWindow(input, now).ok, false);
});

test('the server closes entry and caps an active timer at the earlier deadline', () => {
  const schedule = readArenaScheduleWindow({ startAt: opens, endAt: closes }, now);
  const mock = { ...schedule.window, visibility: 'public', status: 'published', durationMinutes: 25 };
  assert.equal(arenaStatus(mock, opens - 1), 'scheduled');
  assert.equal(arenaStatus(mock, opens), 'live');
  assert.equal(arenaStatus(mock, closes), 'ended');
  assert.equal(arenaDeadline(mock, opens), closes);
  assert.equal(arenaDeadline({ ...mock, durationMinutes: 5 }, opens), opens + 300_000);
  assert.equal(arenaStatus({ ...mock, visibility: 'private' }, opens), 'draft');
});

test('the production SQL saves the cutoff at creation and preserves it on metadata edits', async () => {
  const { readFileSync } = await import('node:fs');
  const { DatabaseSync } = await import('node:sqlite');
  const worker = readFileSync(new URL('../cloudflare/worker.js', import.meta.url), 'utf8');
  const create = worker.match(/\x60(INSERT INTO captain_tests \([\s\S]*?\))\x60/)?.[1];
  const update = worker.match(/\x60(UPDATE captain_tests\s+SET title = \?1, description = \?2,[\s\S]*?WHERE id = \?8)\x60/)?.[1];
  assert.ok(create && update);
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE captain_tests (id TEXT, title TEXT, description TEXT,
    subject TEXT, question_count INTEGER, duration_minutes INTEGER, visibility TEXT,
    status TEXT, captain_uid TEXT, captain_name TEXT, crew_id TEXT, crew_name TEXT,
    attempts_count INTEGER, avg_score INTEGER, created_at INTEGER, updated_at INTEGER,
    start_at INTEGER, end_at INTEGER)`);
  const args = (values) => Object.fromEntries(values.map((v, i) => [`?${i + 1}`, v]));
  db.prepare(create).run(args(['sample', 'Mock', '', 'Math', 1, 20, 'private', 'published', 'captain', 'Captain', null, '', now, opens, closes]));
  const optional = "\${schedule.window ? ', start_at = ?9, end_at = ?10' : ''}";
  const base = ['Updated', '', 'Math', 'private', 'published', 25, now, 'sample'];
  db.prepare(update.replace(optional, '')).run(args(base));
  const get = () => ({...db.prepare('SELECT visibility, start_at, end_at FROM captain_tests').get()});
  assert.deepEqual(get(), { visibility: 'private', start_at: opens, end_at: closes });
  db.prepare(update.replace(optional, ', start_at = ?9, end_at = ?10')).run(args([...base, opens, closes + 1000]));
  assert.deepEqual(get(), { visibility: 'private', start_at: opens, end_at: closes + 1000 });
  db.close();
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { getUpNextArenaSchedule } from '../components/dashboard/home/upNextArenaSchedule';

const now = Date.parse('2026-12-19T09:32:00Z');
const base = { id: 'id', title: 'Mock', status: 'published', visibility: 'public' };

test('shows only open public tests, excluding completed tests, regardless of overrides', () => {
  const { live } = getUpNextArenaSchedule([
    { ...base, id: 'scheduled', startAt: now + 5000 },
    { ...base, id: 'closed', endAt: now },
    { ...base, id: 'draft', status: 'draft', statusMode: 'forceLive' },
    { ...base, id: 'private', visibility: 'private', statusMode: 'forceLive' },
    { ...base, id: 'forced-closed', statusMode: 'forceEnded' },
    { ...base, id: 'finalised', resultsFinalised: true },
    { ...base, id: 'submitted' },
    { ...base, id: 'live', startAt: now, endAt: now + 1000 },
    { ...base, id: 'live', startAt: now, endAt: now + 1000 },
  ], new Set(['submitted']), now);
  assert.deepEqual(live.map(x => x.test.id), ['live']);
});

test('ranks deadlines first; open-ended and forced-live tests never get a made-up countdown', () => {
  const { live } = getUpNextArenaSchedule([
    { ...base, id: 'evergreen', title: 'A', startAt: now },
    { ...base, id: 'override', title: 'B', endAt: now - 1000, statusMode: 'forceLive' },
    { ...base, id: 'late', title: 'C', endAt: now + 4000 },
    { ...base, id: 'soon', title: 'D', endAt: now + 500 },
  ], new Set(), now);
  assert.deepEqual(live.map(x => [x.test.id, x.closesAt]), [
    ['soon', now + 500], ['late', now + 4000], ['evergreen', null], ['override', null],
  ]);
});

test('wakes for exact scheduled starts and closing boundaries, then falls back', () => {
  const tests = [{ ...base, startAt: now + 2700, endAt: now + 5200 }];
  assert.deepEqual(getUpNextArenaSchedule(tests, new Set(), now), { live: [], nextUpdateMs: now + 2700 });
  const open = getUpNextArenaSchedule(tests, new Set(), now + 2700);
  assert.equal(open.live.length, 1);
  assert.equal(open.nextUpdateMs, now + 3200);
  assert.deepEqual(getUpNextArenaSchedule(tests, new Set(), now + 5200), { live: [], nextUpdateMs: null });
});

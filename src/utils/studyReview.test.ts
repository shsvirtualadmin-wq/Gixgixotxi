import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRun, day, targetScore, type Run } from './studyReview';
import { admissionTracks } from '@/constants/admissionAggregates';
const route = admissionTracks['nust-net'].routes![0];
test('target can be solved before NET, including unreachable goals', () => {
  assert.equal(targetScore(route, [9, 12, null], 81)?.needed, 160);
  assert.equal(targetScore(route, [9, 12, 60], 81)?.gap, 0);
  assert.equal(targetScore(route, [9, 12, null], 81.01)?.needed, 161);
  assert.ok(targetScore(route, [9, 12, null], 99)!.needed > 200);
  assert.equal(targetScore(route, [9, null, 60], 80), undefined);
});
test('two distinct Pakistan days and a new miss resets progress', () => {
  const time = Date.parse('2026-01-01T18:59:00Z');
  const run = (id: string, offset: number, picked = 1): Run => ({
    id,
    exam: 'Test',
    time: time + offset,
    items: [
      {
        id: 'q',
        topic: 'Trig',
        question: 'Example',
        options: ['a', 'b'],
        correct: 1,
        picked,
      },
    ],
  });
  const first = applyRun({ runs: [], cards: [] }, run('a', 0, -1));
  const second = applyRun(first, run('b', 1));
  assert.equal(applyRun(second, run('a', 0, -1)), second);
  assert.equal(applyRun(second, run('c', 2)).cards[0].days.length, 1);
  assert.equal(applyRun(second, run('d', 3, 0)).cards[0].days.length, 0);
  assert.notEqual(day(time), day(time + 60000));
  assert.equal(applyRun(second, run('e', 60000)).cards.length, 0);
});

import { mockBooklet } from '@/components/test/mockBooklet';
test('booklet repeats within a slot and isolates accounts and slots', async () => {
  const cache = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(
    globalThis,
    'sessionStorage',
  );
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => cache.get(k),
      setItem: (k: string, v: string) => cache.set(k, v),
    },
  });
  try {
    let draws = 0;
    const draw = async () => [
      {
        id: String(++draws),
        university_id: 'bank',
        question: 'Q',
        option_a: 'a',
        option_b: 'b',
        option_c: 'c',
        option_d: 'd',
        subject: 'Math',
        topic: 'Trig',
        difficulty: 'medium' as const,
        correct: 'a',
      },
    ];
    const get = (uid: string, slot: string) =>
      mockBooklet(uid, 'bank', 'net', slot, draw);
    const a = await get('one', 'A');
    assert.equal('correct' in a[0], false);
    assert.deepEqual(await get('one', 'A'), a);
    assert.notDeepEqual(await get('one', 'B'), a);
    assert.notDeepEqual(await get('two', 'A'), a);
  } finally {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  }
});

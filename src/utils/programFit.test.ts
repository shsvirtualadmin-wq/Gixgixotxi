import test from 'node:test';
import assert from 'node:assert/strict';
import { programsFor } from './programFit';
import { admissionTracks } from '@/constants/admissionAggregates';
const compare = (
  id: string,
  points: number[],
  subjects: string[] = [],
  route = 0,
) => programsFor(id, admissionTracks[id].routes![route], points, subjects);
test('NET uses actual percentage records, skips ranks and rounds required marks up', () => {
  const result = compare('nust-net', [9, 12, 54], ['computer-science']);
  assert(result.every((r) => r.year !== '2026'));
  assert(result[0].related.includes('computer-science'));
  const cs = result.find(
    (r) => r.name === 'BS Computer Science' && r.detail.includes('SEECS'),
  )!;
  assert.equal(cs.goal?.needed, 145);
  assert.equal(cs.met, false);
  assert.equal(
    compare('nust-net', [9, 12, 54.03]).find(
      (r) => r.name === cs.name && r.detail === cs.detail,
    )?.met,
    true,
  );
  assert(compare('nust-net', [5, 14, 74]).every((r) => r.block && !r.met));
  assert(
    compare('comsats', [6, 24, 10]).some((r) => r.goal && r.goal.needed > 100),
  );
});
test('route and campus mismatches are excluded', () => {
  assert.equal(compare('nust-net', [9, 12, 54], [], 2).length, 0);
  assert.equal(compare('air-university', [9, 44, 36]).length, 0);
  assert(
    compare('fast-nuces', [9, 34, 40]).every(
      (r) => !r.name.includes('Civil Engineering'),
    ),
  );
  assert(
    compare('fast-nuces', [15, 45, 30], [], 1).every(
      (r) => !r.name.includes('Software'),
    ),
  );
  assert(compare('uet-ecat', [20, 70], [], 3).every((r) => !r.goal));
});
test('subjects affect ranking without changing cutoff math or granting eligibility', () => {
  const a = compare('nust-net', [9, 12, 54], ['biology']);
  const b = compare('nust-net', [9, 12, 54]);
  assert(a[0].related.includes('biology'));
  assert.deepEqual(
    a.map((r) => r.cutoff).sort(),
    b.map((r) => r.cutoff).sort(),
  );
  assert(
    compare('nums', [10, 23, 50], ['biology']).every((r) => r.block && !r.met),
  );
});

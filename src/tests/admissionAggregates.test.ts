import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admissionTracks, weightedPoints } from '../constants/admissionAggregates.ts';
import { PRE_SEEDED_UNIVERSITIES } from '../constants/d1Universities.ts';

test('covers Boardly university and exam choices without inventing a universal formula', () => {
  const catalogue = new Set([...PRE_SEEDED_UNIVERSITIES.map(({ slug }) => slug === 'ecat' ? 'uet-ecat' : slug), 'tcat', 'ielts']);
  assert.equal(catalogue.size, 22);
  assert.deepEqual(Object.keys(admissionTracks).sort(), [...catalogue].sort());
  for (const track of Object.values(admissionTracks)) {
    assert.equal(new URL(track.source).protocol, 'https:');
    if (!track.routes) assert.ok(track.note);
    if (track.examOnly) assert.equal(track.routes, undefined);
  }
});

test('each available route has unique criteria and adds up to 100 points', () => {
  for (const track of Object.values(admissionTracks)) {
    for (const { criteria } of track.routes ?? []) {
      assert.equal(new Set(criteria.map(([label]) => label)).size, criteria.length);
      assert.ok(criteria.every(([, weight]) => weight > 0 && weight <= 100));
      assert.equal(criteria.reduce((sum, [, weight]) => sum + weight, 0), 100);
    }
  }
});

test('calculates published NUST weights from actual marks and totals', () => {
  assert.equal(weightedPoints('990', '1100', 10)! + weightedPoints('440', '550', 15)! + weightedPoints('140', '200', 75)!, 73.5);
  assert.equal(weightedPoints('75.5', '100', 60), 45.3);
  assert.equal(weightedPoints('0', '200', 75), 0);
});

test('incomplete and out-of-range inputs never produce a result', () => {
  for (const [earned, total] of [['','100'],['90',''],['90','0'],['-1','100'],['101','100'],['NaN','100'],['1','Infinity']]) {
    assert.equal(weightedPoints(earned, total, 50), null);
  }
});

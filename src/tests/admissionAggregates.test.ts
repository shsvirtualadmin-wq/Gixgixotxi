import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admissionTracks, criterionPoints, weightedPoints, noComparableMeritHint, entryTestCriterionIndex } from '../constants/admissionAggregates.ts';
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

test('NET, ECAT, MDCAT and BUET use immutable official denominators', () => {
  const examples = [['nust-net', 200], ['uet-ecat', 400], ['tcat', 400], ['mdcat', 180], ['bahria-university', 100]] as const;
  for (const [track, max] of examples) {
    const testCriterion = admissionTracks[track].routes![0].criteria.at(-1)!;
    assert.equal(testCriterion[2]?.kind, 'marks');
    assert.equal(testCriterion[2]?.max, max);
    assert.equal(criterionPoints(testCriterion, String(max / 2), '999'), testCriterion[1] / 2);
    assert.equal(criterionPoints(testCriterion, String(max + 1), '999'), null);
  }
});

test('scorecards with no verified raw scale use percentages, not editable marks', () => {
  for (const track of ['fast-nuces', 'giki', 'comsats', 'air-university', 'ned-university', 'nums']) {
    const scale = admissionTracks[track].routes![0].criteria.at(-1)![2];
    assert.equal(scale?.kind, 'percentage');
    assert.equal(scale?.max, 100);
  }
  assert.equal(admissionTracks.pieas.routes![0].criteria.at(-1)![2]?.kind, 'percentile');
  assert.equal(admissionTracks.tcat.routes!.at(-1)!.criteria.at(-1)![2]?.kind, 'percentage');
});

test('ACT and SAT use separate scales and school totals are never forced to 100', () => {
  const routes = admissionTracks['nust-net'].routes!;
  const act = routes.find(r => r.label === 'ACT · international seat')!.criteria[0];
  const sat = routes.find(r => r.label === 'SAT · international seat')!.criteria[0];
  assert.equal(act[2]?.max, 36);
  assert.equal(sat[2]?.max, 1600);
  assert.equal(criterionPoints(act, '0', ''), null);
  assert.equal(criterionPoints(sat, '399', ''), null);
  assert.equal(criterionPoints(sat, '1440', ''), 90);
  assert.equal(criterionPoints(routes[0].criteria[0], '990', '1100'), 9);
  assert.equal(criterionPoints(routes[0].criteria[0], '90', ''), null);
});

test('SAT inputs require an official score in ten-point steps; MDCAT accepts 180 raw marks', () => {
  const sat = admissionTracks['nust-net'].routes!.find(r => r.label === 'SAT · international seat')!.criteria[0];
  for (const invalid of ['399', '401', '1441', '1440.5', '1601', '']) {
    assert.equal(criterionPoints(sat, invalid, ''), null);
  }
  for (const score of [400, 410, 1440, 1600]) {
    assert.equal(criterionPoints(sat, String(score), '999'), score / 1600 * 100);
  }
  const mdcat = admissionTracks.mdcat.routes![0].criteria[2];
  assert.equal(criterionPoints(mdcat, '180', '200'), 50);
  assert.equal(criterionPoints(mdcat, '181', '200'), null);
  assert.equal(criterionPoints(mdcat, '170.5', '200'), null);
});

test('unmatched merit reports never direct academic-only routes to a nonexistent target test', () => {
  for (const route of [admissionTracks['uet-ecat'].routes![3], admissionTracks.tcat.routes![1]]) {
    assert.equal(entryTestCriterionIndex(route), -1);
    assert.match(noComparableMeritHint(route), /academic marks only/);
    assert.doesNotMatch(noComparableMeritHint(route), /personal target|test score/);
  }
  assert.match(noComparableMeritHint(admissionTracks.tcat.routes![0]), /Set a personal target above/);
});

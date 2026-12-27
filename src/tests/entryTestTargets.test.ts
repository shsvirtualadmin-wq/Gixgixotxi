import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MDCAT_SCORE, SAT_SCORE } from '../constants/entryTestScoreScales';
import { TARGET_TEST_OPTIONS, normalizeTargetTest, targetTestBounds, mergeWithDefaults } from '../services/customizePreferencesService';

test('MDCAT study goals use the 180-mark official maximum and a valid equivalent default', () => {
  const meta = TARGET_TEST_OPTIONS.find(t => t.id === 'MDCAT')!;
  assert.equal(meta.maxScore, MDCAT_SCORE.max);
  assert.equal(meta.defaultTarget, 167);
  const saved = { primaryTest: 'MDCAT', targetScore: 185, maxScore: 200, universities: ['Medical College'] };
  const normalized = normalizeTargetTest(saved);
  assert.deepEqual(normalized, { ...saved, targetScore: 167, maxScore: 180 });
  assert.equal(saved.targetScore, 185);
  assert.equal(saved.maxScore, 200);
  assert.deepEqual(mergeWithDefaults({ targetTest: saved }).targetTest, normalized);
  assert.equal(normalizeTargetTest({ ...normalized, targetScore: 180 }).targetScore, 180);
  assert.equal(normalizeTargetTest({ ...normalized, targetScore: 190 }).targetScore, 180);
});

test('saved and edited SAT goals are valid official scores and preserve user selections', () => {
  const saved = { primaryTest: 'SAT', targetScore: 1441, maxScore: 1600, universities: ['NUST'] };
  assert.deepEqual(targetTestBounds('SAT', 999), SAT_SCORE);
  assert.deepEqual(normalizeTargetTest(saved), { ...saved, targetScore: 1450 });
  assert.equal(normalizeTargetTest({ ...saved, targetScore: 20 }).targetScore, 400);
  assert.equal(normalizeTargetTest({ ...saved, targetScore: 1601 }).targetScore, 1600);
  assert.equal(normalizeTargetTest({ ...saved, targetScore: 1440 }).targetScore, 1440);
  assert.equal(normalizeTargetTest({ ...saved, targetScore: NaN }).targetScore, 1450);
});

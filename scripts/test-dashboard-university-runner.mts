import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findUniversityCriteria } from '../src/constants/universityCriteria.ts';
import {
  buildSectionDraws, gradeUniversityQuestions, parseChoice, readRunnerClock, validateCustomMinutes,
} from '../src/components/test/configureTestHelpers.ts';

const giki = findUniversityCriteria('uni_giki');
const mcq = (id: string, subject: string) => ({ id, subject, topic: 'Unit' });
const key = (correctAnswer: string) => ({ correctAnswer, explanation: 'Explanation' });
const spec = { positiveMarks: 3, negativeMarks: 1 };

test('NUST engineering and computing practice follows the 100/60/40 pattern', () => {
  const criteria = findUniversityCriteria('uni_nust_net');
  assert.ok(criteria);
  const bank = [
    { subject: 'Math', total: 900, topics: [] },
    { subject: 'Physics', total: 800, topics: [] },
    { subject: 'English', total: 85, topics: [] },
    { subject: 'Chemistry', total: 500, topics: [] },
  ];
  assert.deepEqual(
    buildSectionDraws(criteria, bank).map(({ subject, limit }) => [subject, limit]),
    [['Math', 100], ['Physics', 60], ['English', 40]],
  );
  assert.equal(criteria.hasNegativeMarking, false);
});

test('MDCAT 2026 quotas are exact and shortage does not spill into other subjects', () => {
  const criteria = findUniversityCriteria('uni_mdcat');
  assert.ok(criteria);
  assert.equal(criteria.totalQuestions, 180);
  assert.deepEqual(criteria.sections.map((section) => section.count), [81, 45, 36, 9, 9]);
  assert.equal(criteria.hasNegativeMarking, false);
  const bank = [
    { subject: 'Biology', total: 300, topics: [] },
    { subject: 'Chemistry', total: 4, topics: [] },
    { subject: 'Physics', total: 60, topics: [] },
    { subject: 'English', total: 60, topics: [] },
    { subject: 'Logical Reasoning', total: 60, topics: [] },
  ];
  assert.deepEqual(buildSectionDraws(criteria, bank).map(({ limit }) => limit), [81, 4, 36, 9, 9]);
});

test('GIKI applies subject weights, exempts ungradable questions and never invents a key', () => {
  const questions = [
    mcq('math', 'Maths'), mcq('physics', 'Physics'),
    mcq('english', 'English'), mcq('missing', 'Mathematics'),
    mcq('corrupt', 'Physics'), mcq('unanswered', 'English'),
  ];
  const result = gradeUniversityQuestions(questions,
    { math: 'B', physics: 'A', english: 'A', missing: 'A', corrupt: 'A' },
    { math: key(' b '), physics: key('B'), english: key('B'), corrupt: key('5'), unanswered: key('D') },
    giki, spec,
  );
  assert.equal(result.answeredCount, 5);
  assert.equal(result.correctCount, 1);
  assert.equal(result.wrongCount, 2);
  assert.equal(result.ungradedCount, 2);
  assert.equal(result.maxScore, 8);
  assert.equal(result.score, 2);
  assert.equal(result.accuracy, 25);
  assert.equal(result.verifiedMap.missing, undefined);
  assert.equal(result.verifiedMap.corrupt, undefined);
  assert.equal(parseChoice(undefined), undefined);
});

test('running clock catches hard deadline after a hidden tab and rejects fractional durations', () => {
  assert.deepEqual(readRunnerClock(1000, 61_000, 1600), { remaining: 60, elapsed: 0 });
  assert.deepEqual(readRunnerClock(1000, 61_000, 48_100), { remaining: 13, elapsed: 47 });
  assert.deepEqual(readRunnerClock(1000, 61_000, 121_000), { remaining: 0, elapsed: 60 });
  assert.equal(validateCustomMinutes('1.5').valid, false);
  assert.equal(validateCustomMinutes(' 5 ').minutes, 5);
});

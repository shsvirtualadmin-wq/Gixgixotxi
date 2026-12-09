import assert from 'node:assert/strict';
import test from 'node:test';
import {
  attemptedAccuracy, clearExamDraft, examQuestionSignature, examSecondsLeft, examTimestampMs,
  missedTopicPracticeLink, normalizeExamProgress, readExamDraft, writeExamDraft,
} from './examStudyFlow';

test('absolute persisted deadline does not pause or refill on refresh or backgrounding', () => {
  const deadline = examTimestampMs({ seconds: 123, nanoseconds: 500_000_000 });
  assert.equal(deadline, 123_500);
  assert.equal(examSecondsLeft(deadline!, 118_200), 6);
  assert.equal(examSecondsLeft(deadline!, 122_900), 1);
  assert.equal(examSecondsLeft(deadline!, 123_500), 0);
  assert.equal(examSecondsLeft(deadline!, 150_000), 0);
  assert.equal(examTimestampMs('2026-12-10T00:01:00Z'), Date.UTC(2026, 11, 10, 0, 1));
  assert.equal(examTimestampMs({ seconds: Number.NaN }), null);
});

test('answer drafts validate question/choice indexes and preserve intentional blanks', () => {
  const questions = [{ options: ['A', 'B'] }, { options: ['A', 'B', 'C'] }, { options: ['A'], isUnavailable: true }];
  assert.deepEqual(normalizeExamProgress({
    answers: { '0': 0, '1': 6, '2': 0, '12': 0, '-1': 0, '01': 1 }, flagged: [1, 1, -1, 7], index: 1,
  }, questions), { answers: { '0': 0 }, flagged: [1], index: 1 });
  assert.deepEqual(normalizeExamProgress({ answers: {}, flagged: [], index: 7 }, questions), {
    answers: {}, flagged: [], index: 0,
  });
});

test('same-tab drafts never cross accounts, attempts, or shuffled question sets', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const fixture = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true,
    value: { getItem: (k: string) => fixture.get(k) ?? null, setItem: (k: string, v: string) => fixture.set(k, v), removeItem: (k: string) => fixture.delete(k) },
  });
  try {
    const old = examQuestionSignature([{ id: 'mcq-1', optionMapping: [0, 1] }]);
    const next = examQuestionSignature([{ id: 'mcq-1', optionMapping: [1, 0] }]);
    const progress = { answers: {}, flagged: [0], index: 0 };
    writeExamDraft('user-a', 'attempt-1', old, progress);
    assert.deepEqual(readExamDraft('user-a', 'attempt-1', old), progress);
    assert.equal(readExamDraft('user-b', 'attempt-1', old), null);
    assert.equal(readExamDraft('user-a', 'attempt-2', old), null);
    assert.equal(readExamDraft('user-a', 'attempt-1', next), null);
    clearExamDraft('user-a', 'attempt-1');
    assert.equal(readExamDraft('user-a', 'attempt-1', old), null);
  } finally {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  }
});

test('attempted accuracy excludes blanks and known missed topics point to practice', () => {
  assert.equal(attemptedAccuracy(2, 1), 67);
  assert.equal(attemptedAccuracy(0, 0), null);
  assert.equal(attemptedAccuracy(0, 3), 0);
  assert.equal(missedTopicPracticeLink({ subject: 'Mathematics', chapter: 'Integration by Parts' }),
    '/mcqs/mathematics/integration-by-parts');
  assert.equal(missedTopicPracticeLink({ subject: 'Mathematics', chapter: 'General' }), null);
  assert.equal(missedTopicPracticeLink({ subject: 'Unknown', chapter: 'Integration by Parts' }), null);
});

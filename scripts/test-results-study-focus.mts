import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latestCompletedPractice, missedPracticeItems, practiceMissedCount, practiceReviewUrl } from '../src/utils/resultsStudyFocus.ts';
import type { AttemptDoc } from '../src/types/index.ts';

const attempt = (id: string, status: AttemptDoc['status'], at: number): AttemptDoc => ({
  id, status, userId: 'fixture', totalQuestions: 4, timed: false, durationSeconds: 0,
  createdAt: { seconds: at },
});
test('study focus uses the latest completed attempt, never an in-progress or abandoned test', () => {
  const old = attempt('old', 'completed', 3);
  const current = { ...attempt('current', 'completed', 1), submittedAt: { seconds: 5 }, wrongAnswers: 1, unanswered: 2 };
  assert.equal(latestCompletedPractice([old, attempt('abandoned', 'abandoned', 9), current])?.id, 'current');
  assert.equal(latestCompletedPractice([attempt('started', 'in_progress', 10)]), null);
  assert.equal(practiceMissedCount(current), 3);
  assert.equal(practiceMissedCount({ ...current, status: 'abandoned' }), 0);
});
test('retry includes wrong and blank answers but excludes correct, missing and invalid questions', () => {
  const q = { id: 'q', question: 'What is 2 + 2?', topic: 'Math', options: ['3', '4'], correct: 1, picked: 0 };
  const items = missedPracticeItems([q, { ...q, id: 'blank', picked: -1 }, { ...q, picked: 1 },
    { ...q, correct: -1 }, { ...q, correct: 9 }, { ...q, question: ' ' }]);
  assert.deepEqual(items.map((x) => x.id), ['q', 'blank']);
  assert.equal(practiceReviewUrl('a/b', 'retry'), '/test/a%2Fb/result?review=retry');
});

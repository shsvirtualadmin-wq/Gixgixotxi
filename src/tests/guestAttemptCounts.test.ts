import assert from 'node:assert/strict';
import test from 'node:test';
import { getGuestAttemptCounts } from '../utils/guestAttemptCounts.ts';

test('one answer in a 100-question paper adds one solved, not 100', () => {
  assert.deepEqual(
    getGuestAttemptCounts({ totalQuestions: 100, answeredCount: 1, wrongCount: 1 }, { questionsSolvedDelta: 1 }),
    { solvedDelta: 1, correctDelta: 0 }
  );
});

test('legacy summaries derive answered from unanswered or supplied deltas, preserving zero', () => {
  assert.equal(getGuestAttemptCounts({ totalQuestions: 100, unanswered: 100 }, { questionsSolvedDelta: 10 }).solvedDelta, 0);
  assert.equal(getGuestAttemptCounts({ totalQuestions: 100 }, { questionsSolvedDelta: 4 }).solvedDelta, 4);
  assert.equal(getGuestAttemptCounts({ totalQuestions: 100 }, { statsDelta: { questionsSolvedDelta: 3 } }).solvedDelta, 3);
});

test('unknown counts are not guessed; counts cannot exceed known attempt size', () => {
  assert.deepEqual(getGuestAttemptCounts({ totalQuestions: 100 }, {}), { solvedDelta: 0, correctDelta: 0 });
  assert.deepEqual(
    getGuestAttemptCounts({ totalQuestions: 6, answeredCount: 8, correctAnswers: 8 }, {}),
    { solvedDelta: 6, correctDelta: 6 }
  );
});

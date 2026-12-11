import assert from 'node:assert/strict';
import test from 'node:test';
import type { AmbassadorCustomTest } from '../src/services/ambassadorTestService.ts';
import { getExaminerOverview } from '../src/utils/examinerWorkspace.ts';

const now = Date.parse('2026-12-11T06:00:00Z');
const hour = 3_600_000;

function quiz(id: string, overrides: Partial<AmbassadorCustomTest> = {}): AmbassadorCustomTest {
  return {
    id, title: id, description: '', subject: 'Math', durationMinutes: 10, questions: [],
    questionCount: 10, captainUid: 'owner', captainName: '', creatorUid: 'owner', creatorName: '',
    creatorShortId: '', crewName: '', visibility: 'public', status: 'published', isPublic: true,
    attemptsCount: 0, createdAt: now, startAt: now + hour, endAt: now + 2 * hour, ...overrides,
  };
}

test('Next up picks the earliest eligible public mock, with a stable tie break', () => {
  const quizzes = [
    quiz('later', { startAt: now + 1.5 * hour }), quiz('z'), quiz('a'),
    quiz('private', { visibility: 'private', startAt: now + 1000 }),
    quiz('forced', { statusMode: 'forceLive', startAt: now + 1000 }),
    quiz('no-questions', { questionCount: 0, startAt: now + 1000 }),
    quiz('invalid-end', { startAt: now + 1000, endAt: now }),
    quiz('other-owner', { captainUid: 'other', creatorUid: 'other', startAt: now + 1000 }),
  ];
  assert.equal(getExaminerOverview(quizzes, now, 'owner', false).nextMock?.id, 'a');
  assert.equal(getExaminerOverview(quizzes, now, 'staff', true).nextMock?.id, 'other-owner');
  assert.equal(getExaminerOverview(quizzes, now, undefined, false).nextMock, null);
});

test('Needs attention lists an owned unscheduled draft and the most recent completed mock with attempts', () => {
  const quizzes = [
    quiz('private-draft', { status: 'draft', visibility: 'private', startAt: null }),
    quiz('other-draft', { status: 'draft', startAt: null, captainUid: 'other', creatorUid: 'other' }),
    quiz('already-scheduled', { status: 'draft' }),
    quiz('draft', { status: 'draft', startAt: null }),
    quiz('no-attempts', { startAt: now - hour, endAt: now - 100 }),
    quiz('earlier-results', { startAt: now - 3 * hour, endAt: now - hour, attemptsCount: 12 }),
    quiz('recent-results', { startAt: now - hour, endAt: now - 1000, attemptsCount: 3 }),
    quiz('live', { startAt: now - 1000, endAt: now + hour, attemptsCount: 12 }),
  ];
  const summary = getExaminerOverview(quizzes, now, 'owner', false);
  assert.equal(summary.nextMock, null);
  assert.equal(summary.draft?.id, 'draft');
  assert.equal(summary.completed?.id, 'recent-results');
  assert.deepEqual(getExaminerOverview([], now, 'owner', false), { nextMock: null, draft: null, completed: null });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import type { D1WeakChapterItem } from '@/services/universityMcqService';
import { getNextStudyAction } from './nextStudyAction';

const chapter = (key: string, overrides: Partial<D1WeakChapterItem> = {}): D1WeakChapterItem => ({
  id: key, universityId: 'uni', universityName: 'University', universitySlug: 'uni',
  subject: 'Math', topic: key, answered: 5, correct: 2, accuracy: 40, isUniversityLive: true,
  ...overrides,
});

test('next action only recommends live, concrete chapters after three answers', () => {
  const items = [
    chapter('Unavailable', { isUniversityLive: false, accuracy: 10 }),
    chapter('One miss', { answered: 1, accuracy: 0 }),
    chapter('General', { accuracy: 5 }),
    chapter('Sequences', { accuracy: 65 }),
    chapter('Quadratics', { accuracy: 40 }),
    chapter('Functions', { accuracy: 40, answered: 8 }),
  ];
  assert.deepEqual(getNextStudyAction(items, 12), { kind: 'topic', topic: items[5] });
});

test('unproven weak topics send students to normal practice instead of launching a test', () => {
  assert.deepEqual(getNextStudyAction([chapter('One miss', { answered: 1 })], 1),
    { kind: 'practice', first: false });
  assert.deepEqual(getNextStudyAction([], 0), { kind: 'practice', first: true });
});

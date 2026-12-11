import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearUniversityResume, readUniversityResume, writeUniversityResume, type UniversityResume,
} from './universityRunnerResume.ts';
import { readRunnerClock } from './configureTestHelpers.ts';

function fixture() {
  const m = new Map<string, string>();
  const storage = {
    getItem(key: string) { return m.get(key) ?? null; },
    setItem(key: string, val: string) { m.set(key, val); },
    removeItem(key: string) { m.delete(key); },
  };
  const now = 2_000_000_000_000;
  const q = { id: 'q1', university_id: 'u1', subject: 'Math', topic: 'Algebra', question: 'Practice question',
    option_a: 'a', option_b: 'b', option_c: 'c', option_d: 'd', difficulty: 'medium' as const,
    correct_answer: 'B', explanation: 'Answer-key information is not stored' };
  const data: UniversityResume = {
    uid: 'student', attemptId: 'existing-counted-session', universityId: 'u1',
    subject: 'Math', topic: 'Algebra', startedAt: now - 30_000, deadline: now + 30_000,
    questions: [q], answers: { q1: 'B', ignored: 'A' }, flags: { q1: true, ignored: true },
    index: 99, notice: null,
  };
  return { m, storage, now, data };
}

test('reload keeps the same attempt, questions, flags and original wall-clock deadline', () => {
  const { m, storage, now, data } = fixture();
  writeUniversityResume(storage, data);
  assert.doesNotMatch([...m.values()][0], /correct_answer|Answer-key information/);
  const reloaded = readUniversityResume(storage, 'student', now + 5_000)!;
  assert.equal(reloaded.attemptId, data.attemptId);
  assert.equal(reloaded.answers.q1, 'B');
  assert.equal(reloaded.flags.q1, true);
  assert.equal(reloaded.answers.ignored, undefined);
  assert.equal(reloaded.index, 0);
  assert.equal(readRunnerClock(reloaded.startedAt, reloaded.deadline, now + 5_000).remaining, 25);
  assert.equal(readRunnerClock(reloaded.startedAt, reloaded.deadline, now + 70_000).remaining, 0);
});

test('resume is per-account, rejects stale or incompatible snapshots, and clears on completion', () => {
  const { storage, now, data } = fixture();
  writeUniversityResume(storage, data);
  assert.equal(readUniversityResume(storage, 'another-account', now), null);
  assert.equal(readUniversityResume(storage, 'student', now + 90_000_000), null);
  writeUniversityResume(storage, { ...data, universityId: 'invalid-bank' });
  assert.equal(readUniversityResume(storage, 'student', now), null);
  clearUniversityResume(storage, 'student');
  assert.equal(readUniversityResume(storage, 'student', now), null);
});

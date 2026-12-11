import type { AmbassadorCustomTest } from '../services/ambassadorTestService';
import { computeGrandLineTestStatus } from './grandLineSchedule.ts';

/** Inspect only the quizzes already returned to this workspace, with no extra requests. */
export function getExaminerOverview(
  tests: readonly AmbassadorCustomTest[],
  nowMs: number,
  uid: string | undefined,
  isSuperAdmin: boolean,
) {
  let nextMock: AmbassadorCustomTest | null = null;
  let draft: AmbassadorCustomTest | null = null;
  let completed: AmbassadorCustomTest | null = null;

  for (const test of tests) {
    const owned = Boolean(uid && (test.captainUid === uid || test.creatorUid === uid));
    const status = computeGrandLineTestStatus(test, nowMs);
    const start = test.startAt;

    // Match the existing registration editor rule: only a superadmin or the
    // captain of a published, scheduled public mock can change its registration.
    if ((isSuperAdmin || (uid && test.captainUid === uid)) &&
      test.status === 'published' && test.visibility === 'public' &&
      (!test.statusMode || test.statusMode === 'auto') && test.questionCount > 0 &&
      start && start > nowMs && (test.endAt == null || test.endAt > start) &&
      status === 'scheduled' &&
      (!nextMock || start < Number(nextMock.startAt) ||
        (start === nextMock.startAt && test.id < nextMock.id))) {
      nextMock = test;
    }

    if (!owned && !isSuperAdmin) continue;
    if (!draft && test.visibility === 'public' && status === 'draft' &&
      (!start || start <= nowMs)) draft = test;
    if (status === 'ended' && test.attemptsCount > 0 &&
      (!completed || (test.endAt ?? test.startAt ?? 0) > (completed.endAt ?? completed.startAt ?? 0))) {
      completed = test;
    }
  }
  return { nextMock, draft, completed };
}

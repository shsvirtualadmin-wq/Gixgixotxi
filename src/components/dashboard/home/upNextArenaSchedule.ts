import {
  computeGrandLineTestStatus,
  normalizeOptionalTimestampMs,
  normalizeStatusMode,
  type GrandLineScheduleTestLike,
} from '@/utils/grandLineSchedule';

type ArenaTest = GrandLineScheduleTestLike & { id: string; title: string };

export function getUpNextArenaSchedule<T extends ArenaTest>(
  tests: readonly T[],
  completedIds: ReadonlySet<string>,
  nowMs: number,
) {
  const visible = new Map<string, { test: T; closesAt: number | null }>();
  let nextUpdateMs = Infinity;
  for (const test of tests) {
    // Even force-live overrides must not put private/draft or completed tests
    // into a discovery card. Use the exact Arena clock/status for the rest.
    if (!test.id || test.status !== 'published' || test.visibility !== 'public' ||
        completedIds.has(test.id) || visible.has(test.id)) continue;
    const phase = computeGrandLineTestStatus(test, nowMs);
    if (phase === 'scheduled') {
      const startsAt = normalizeOptionalTimestampMs(test.startAt);
      if (startsAt && startsAt > nowMs) nextUpdateMs = Math.min(nextUpdateMs, startsAt);
      continue;
    }
    if (phase !== 'live') continue;

    const closesAt = normalizeStatusMode(test.statusMode) === 'forceLive'
      ? null
      : normalizeOptionalTimestampMs(test.endAt);
    if (closesAt && closesAt > nowMs) {
      const secondsLeft = Math.ceil((closesAt - nowMs) / 1000);
      // Compact labels show minutes beyond one hour, and seconds below it.
      const step = secondsLeft > 3600 ? (secondsLeft % 60 || 60) : 1;
      const labelChangeAt = closesAt - (secondsLeft - step) * 1000;
      nextUpdateMs = Math.min(nextUpdateMs, closesAt, labelChangeAt);
    }
    visible.set(test.id, { test, closesAt });
  }

  const live = [...visible.values()].sort((a, b) =>
    (a.closesAt ?? Infinity) - (b.closesAt ?? Infinity) ||
    a.test.title.localeCompare(b.test.title) || a.test.id.localeCompare(b.test.id)
  );
  return { live, nextUpdateMs: Number.isFinite(nextUpdateMs) ? nextUpdateMs : null };
}

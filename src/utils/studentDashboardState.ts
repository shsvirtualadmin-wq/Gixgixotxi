import type { StreakSnapshot } from '../services/boardlyStreakService';

export type StudyHistorySegments = Array<'db-on' | 'db-nx' | ''>;

export function dashboardStreakSummary(
  snapshot: StreakSnapshot | null,
  shiftDay: (day: string, offset: number) => string
): { count: number | null; unavailable: boolean; segments: StudyHistorySegments } {
  if (!snapshot?.summaryReady) {
    return { count: null, unavailable: Boolean(snapshot?.error), segments: [] };
  }
  const segments: StudyHistorySegments = snapshot.historyStatus === 'ready'
    ? Array.from({ length: 7 }, (_, index) => {
        const offset = index - 6;
        const completed = (snapshot.days[shiftDay(snapshot.todayKey, offset)]?.doneCount ?? 0) > 0;
        return completed ? 'db-on' : offset === 0 ? 'db-nx' : '';
      })
    : [];
  return { count: snapshot.state.current, unavailable: false, segments };
}

export function dashboardGreeting(hour: number, firstName: string, profileLoading: boolean, short = false): string | null {
  if (!firstName && profileLoading) return null;
  const salutation = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const title = `${salutation}${firstName ? `, ${firstName}` : ''}`;
  return short ? title : `${title}! Ready to practice today?`;
}

export function knownCounter(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

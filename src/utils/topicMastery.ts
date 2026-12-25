import type { PlanTier } from '../lib/planTier';

export const MASTERY_PAGE_SIZE = 24;
export const MASTERY_REQUESTS_PER_MINUTE = 12;
export function hasTopicMastery(plan: PlanTier | string | null | undefined): boolean {
  // Boardly display brands intentionally differ from legacy IDs: 'plus' = Pro, 'pro' = Plus.
  return plan === 'plus' || plan === 'max';
}
export function masteryDateKey(now = Date.now()): string {
  return new Date(now + 5 * 3600_000).toISOString().slice(0, 10);
}
// Charge one chapter practice against the existing daily tests counter.
// The conflict predicate atomically prevents concurrent starts crossing the cap.
export const MASTERY_RESERVE_SQL = `INSERT INTO daily_starter_usage
 (uid,pkt_date,tests_started,practice_attempts,questions_solved,ai_tutor_tokens,updated_at)
 VALUES (?1,?2,1,1,0,0,?4)
 ON CONFLICT(uid,pkt_date) DO UPDATE SET
 tests_started = daily_starter_usage.tests_started + 1,
 practice_attempts = MAX(daily_starter_usage.practice_attempts + 1, daily_starter_usage.tests_started + 1),
 updated_at = excluded.updated_at
 WHERE daily_starter_usage.tests_started < ?3`;

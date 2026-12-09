/** An explicit exit closes an existing attempt; it never creates one or grades it. */
export function decideAttemptExit(status: unknown): 'close' | 'unchanged' | 'reject' {
  if (status === 'abandoned') return 'unchanged';
  if (status === 'in_progress' || status === 'in-progress') return 'close';
  return 'reject';
}

export function prependUniqueAttempt<T extends { id: string }>(
  history: T[], attempt: T,
): T[] {
  return history.some(({ id }) => id === attempt.id) ? history : [attempt, ...history].slice(0, 100);
}

export function isScoredPracticeAttempt(attempt: { status?: string; score?: number }): boolean {
  return attempt.status !== 'abandoned' && (attempt.status === 'completed' || attempt.score !== undefined);
}

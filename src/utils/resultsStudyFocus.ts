import type { AttemptDoc } from '@/types/index';
import type { Item } from '@/utils/studyReview';

export function missedPracticeItems(items: readonly Item[]) {
  return items.filter((item) =>
    item.picked !== item.correct &&
    Number.isInteger(item.correct) &&
    item.correct >= 0 &&
    item.correct < item.options.length &&
    item.question.trim().length > 0,
  );
}

export function practiceMissedCount(attempt: AttemptDoc): number {
  const count = (n?: number) => typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  return attempt.status === 'completed' ? count(attempt.wrongAnswers) + count(attempt.unanswered) : 0;
}

export function latestCompletedPractice(attempts: readonly AttemptDoc[]) {
  function time(value: unknown): number {
    if (value && typeof value === 'object' && 'seconds' in value) return Number(value.seconds) * 1_000 || 0;
    if (typeof value === 'string') return Date.parse(value) || 0;
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  }

  return attempts.reduce<AttemptDoc | null>((best, attempt) => {
    if (attempt.status !== 'completed') return best;
    const at = time(attempt.submittedAt) || time(attempt.createdAt);
    const bt = best && (time(best.submittedAt) || time(best.createdAt));
    return !best || at > (bt ?? 0) ? attempt : best;
  }, null);
}

export function practiceReviewUrl(id: string, view?: 'mistakes' | 'retry') {
  return `/test/${encodeURIComponent(id)}/result${view ? `?review=${view}` : ''}`;
}

import type { D1WeakChapterItem } from '@/services/universityMcqService';

export type NextStudyAction =
  | { kind: 'topic'; topic: D1WeakChapterItem }
  | { kind: 'practice'; first: boolean };

// A single miss isn't enough evidence to call a topic weak. Only recommend
// concrete chapters that still have a usable bank.
export function getNextStudyAction(
  weakChapters: readonly D1WeakChapterItem[],
  questionsSolved: number,
): NextStudyAction {
  let choice: D1WeakChapterItem | undefined;
  for (const item of weakChapters) {
    if (
      !item.isUniversityLive || !Number.isFinite(item.answered) || item.answered < 3 ||
      !Number.isFinite(item.accuracy) || item.accuracy < 0 || item.accuracy >= 80 ||
      !item.subject?.trim() || !item.topic?.trim() || /^(all topics|general|all)$/i.test(item.topic.trim())
    ) continue;
    if (!choice || item.accuracy < choice.accuracy ||
      (item.accuracy === choice.accuracy && item.answered > choice.answered)) {
      choice = item;
    }
  }
  return choice ? { kind: 'topic', topic: choice } : { kind: 'practice', first: !(questionsSolved > 0) };
}

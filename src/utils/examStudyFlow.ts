import { findSubjectSlug, getChaptersForSubject } from '@/constants/taxonomy';
import type { AttemptQuestion } from '@/types/index';

export function examTimestampMs(value: unknown): number | null {
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  if (value && typeof value === 'object' && 'seconds' in value && typeof value.seconds === 'number') {
    const nanos = 'nanoseconds' in value && typeof value.nanoseconds === 'number' ? value.nanoseconds : 0;
    const ms = value.seconds * 1000 + nanos / 1_000_000;
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function examSecondsLeft(deadline: number, now: number): number {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

export interface ExamProgress {
  answers: Record<string, number>;
  flagged: number[];
  index: number;
}

export function normalizeExamProgress(
  value: Partial<ExamProgress>,
  questions: readonly Pick<AttemptQuestion, 'options' | 'isUnavailable'>[]
): ExamProgress {
  const validIndex = (index: number) => Number.isInteger(index) && index >= 0 && index < questions.length;
  const answers: Record<string, number> = {};
  if (value.answers && typeof value.answers === 'object') {
    for (const [rawIndex, choice] of Object.entries(value.answers)) {
      const index = Number(rawIndex);
      if (String(index) !== rawIndex || !validIndex(index) || questions[index].isUnavailable) continue;
      if (Number.isInteger(choice) && choice >= 0 && choice < questions[index].options.length) {
        answers[rawIndex] = choice;
      }
    }
  }
  return {
    answers,
    flagged: Array.isArray(value.flagged) ? [...new Set(value.flagged.filter(validIndex))] : [],
    index: typeof value.index === 'number' && validIndex(value.index) ? value.index : 0,
  };
}

function draftKey(uid: string, attemptId: string) {
  return `boardly:exam-draft:v1:${encodeURIComponent(uid)}:${encodeURIComponent(attemptId)}`;
}

// This is only a same-tab refresh backup. It cannot set the deadline or grades.
export function examQuestionSignature(
  questions: readonly Pick<AttemptQuestion, 'id' | 'optionMapping'>[]
) {
  return JSON.stringify(questions.map(({ id, optionMapping }) => [id, optionMapping]));
}

export function readExamDraft(uid: string, attemptId: string, signature: string): Partial<ExamProgress> | null {
  try {
    const raw = sessionStorage.getItem(draftKey(uid, attemptId));
    const entry = raw ? JSON.parse(raw) : null;
    if (!entry || entry.signature !== signature || !entry.progress || typeof entry.progress !== 'object') return null;
    return entry.progress;
  } catch {
    return null;
  }
}

export function writeExamDraft(uid: string, attemptId: string, signature: string, progress: ExamProgress) {
  try { sessionStorage.setItem(draftKey(uid, attemptId), JSON.stringify({ signature, progress })); } catch { /* unavailable storage */ }
}

export function clearExamDraft(uid: string, attemptId: string) {
  try { sessionStorage.removeItem(draftKey(uid, attemptId)); } catch { /* unavailable storage */ }
}

export function attemptedAccuracy(correct: number, wrong: number) {
  const attempted = correct + wrong;
  return attempted > 0 ? Math.round((100 * correct) / attempted) : null;
}

const normalizeLabel = (text: string) => text.trim().toLowerCase().replace(/[\s_-]+/g, '-');

export function missedTopicPracticeLink(question: Pick<AttemptQuestion, 'subject' | 'chapter'>): string | null {
  const subject = question.subject ? findSubjectSlug(question.subject) : undefined;
  if (!subject || !question.chapter) return null;
  const label = normalizeLabel(question.chapter);
  const chapter = getChaptersForSubject(subject).find((item) =>
    normalizeLabel(item.slug) === label || normalizeLabel(item.name) === label
  );
  return chapter ? `/mcqs/${encodeURIComponent(subject)}/${encodeURIComponent(chapter.slug)}` : null;
}

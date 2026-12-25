import type { D1McqRow } from '../constants/d1Universities';

export const STUDY_PAGE_SIZE = 24;
export interface ChapterStudyScope {
  universityId: string;
  subject: string;
  topic: string;
}
export interface ChapterStudyPageData {
  mcqs: D1McqRow[];
  total: number;
  offset: number;
}

export function chapterStudyParams(scope: ChapterStudyScope, offset: number): URLSearchParams {
  if (!scope.universityId.trim() || !scope.subject.trim() || !scope.topic.trim() ||
      !Number.isSafeInteger(offset) || offset < 0) {
    throw new Error('Choose a bank, subject and chapter first.');
  }
  return new URLSearchParams({
    university_id: scope.universityId,
    subject: scope.subject,
    topic: scope.topic,
    chapter_browse: '1',
    include_answers: '1',
    offset: String(offset),
    limit: String(STUDY_PAGE_SIZE),
  });
}

export function parseChapterStudyPage(raw: unknown, scope: ChapterStudyScope, offset: number): ChapterStudyPageData {
  const data = raw as Record<string, unknown> | null;
  if (!data || data.success !== true || !Array.isArray(data.mcqs) ||
      !Number.isSafeInteger(data.total) || Number(data.total) < 0 || data.offset !== offset) {
    throw new Error('Could not load this chapter. Please try again.');
  }
  const total = Number(data.total);
  const mcqs = data.mcqs as D1McqRow[];
  const ids = new Set<string>();
  if (mcqs.length !== Math.min(STUDY_PAGE_SIZE, Math.max(0, total - offset))) {
    throw new Error('The chapter count changed. Please try again.');
  }
  for (const q of mcqs) {
    if (!q || typeof q.id !== 'string' || !q.id || ids.has(q.id) ||
        q.university_id !== scope.universityId ||
        (q.subject || 'General') !== scope.subject || (q.topic || 'General') !== scope.topic ||
        typeof q.question !== 'string' || !q.question.trim() ||
        [q.option_a, q.option_b, q.option_c, q.option_d].some(x => typeof x !== 'string')) {
      throw new Error('Chapter data did not match the selected questions. Please try again.');
    }
    ids.add(q.id);
  }
  return { mcqs, total, offset };
}

// Use only declared answer keys. Never infer A for an absent or invalid answer.
export function studyAnswerLetter(question: Pick<D1McqRow, 'correct_answer'>): string | null {
  const answer = String(question.correct_answer || '').trim().toUpperCase();
  return /^[ABCD]$/.test(answer) ? answer : null;
}

export function chapterStudyHref(scope: ChapterStudyScope, universityName: string, paper?: string | null, topicScope?: string | null, linkedFrom?: string | null): string {
  const query = new URLSearchParams({
    bank: scope.universityId, name: universityName, subject: scope.subject, topic: scope.topic,
  });
  if (paper) query.set('paper', paper);
  if (topicScope) query.set('topicScope', topicScope);
  if (linkedFrom && linkedFrom !== scope.universityId) query.set('linkedFrom', linkedFrom);
  return '/dashboard/practice/study?' + query.toString();
}

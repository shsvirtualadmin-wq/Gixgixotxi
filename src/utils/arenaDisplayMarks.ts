import { UET_ECAT_SCORING } from '../constants/ecatScoring.ts';

/** Arena persists number of correct answers for accuracy and cross-test rankings.
 * Present marks separately for identified UET ECAT tests without changing historical attempts.
 * Taxila TCAT and arbitrary tests mentioning ECAT are not UET ECAT papers. */
export function arenaDisplayMarks(title: string | undefined, subject: string | undefined, correct: number, total: number) {
  const isUetEcat = /^(?:uet\s*\(ecat\)|uet\s+(?:lahore\s+)?ecat)(?:\s*[·:–—-]|$)/i.test(title?.trim() ?? '') ||
    /^(?:uet\s*\(ecat\)|uet\s+(?:lahore\s+)?ecat)$/i.test(subject?.trim() ?? '');
  const multiplier = isUetEcat ? UET_ECAT_SCORING.correctMarks : 1;
  return { score: correct * multiplier, maxScore: total * multiplier, isUetEcat };
}

export function arenaScoreText(title: string | undefined, subject: string | undefined, correct: number, total: number): string {
  const mark = arenaDisplayMarks(title, subject, correct, total);
  return `${mark.score}/${mark.maxScore}${mark.isUetEcat ? ' marks' : ''}`;
}

type AttemptSummary = {
  totalQuestions?: unknown;
  answeredCount?: unknown;
  unanswered?: unknown;
  correctCount?: unknown;
  correctAnswers?: unknown;
  wrongCount?: unknown;
  wrongAnswers?: unknown;
};

type SubmittedDeltas = {
  questionsSolvedDelta?: unknown;
  statsDelta?: {
    questionsSolvedDelta?: unknown;
    correctAnswersDelta?: unknown;
  };
};

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

/** Count answers submitted, not the size of the exam or its weighted marks. */
export function getGuestAttemptCounts(attempt: AttemptSummary, submitted: SubmittedDeltas) {
  const total = count(attempt.totalQuestions);
  const unanswered = count(attempt.unanswered);
  const correct =
    count(attempt.correctAnswers) ??
    count(attempt.correctCount) ??
    count(submitted.statsDelta?.correctAnswersDelta);
  const wrong = count(attempt.wrongAnswers) ?? count(attempt.wrongCount);
  const answered =
    count(attempt.answeredCount) ??
    (total !== undefined && unanswered !== undefined ? Math.max(0, total - unanswered) : undefined) ??
    (correct !== undefined && wrong !== undefined ? correct + wrong : undefined) ??
    count(submitted.questionsSolvedDelta) ??
    count(submitted.statsDelta?.questionsSolvedDelta) ??
    0;
  const solvedDelta = total === undefined ? answered : Math.min(total, answered);
  return { solvedDelta, correctDelta: Math.min(solvedDelta, correct ?? 0) };
}

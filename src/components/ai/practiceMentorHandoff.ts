type PracticeExplanationInput = {
  question: string;
  choices: readonly string[];
  selectedIndex?: number | null;
  correctIndex?: number | null;
  explanation?: string | null;
  returnTo?: string;
};

type PracticeExplanation = {
  kind: 'boardly-practice-explanation';
  draft: string;
  returnTo: string | null;
};

const MAX_DRAFT_LENGTH = 4800;

function boundedText(text: string | null | undefined, max: number) {
  const cleaned = (text || '').trim();
  return cleaned.length <= max ? cleaned : cleaned.slice(0, max - 1).trimEnd() + '…';
}

function safeResultPath(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 1024 || input.includes('\\') ||
      Array.from(input).some((character) => character.charCodeAt(0) < 32)) return null;
  const path = input.split(/[?#]/, 1)[0];
  return /^(?:\/test\/[^/]+\/result|\/(?:dashboard\/)?(?:history|results)\/[^/]+|\/(?:grand-line\/)?tests?\/[^/]+\/result)\/?$/.test(path)
    ? input
    : null;
}

function choiceName(index: number) {
  return String.fromCharCode(65 + index);
}

export function createPracticeMentorHandoff(input: PracticeExplanationInput): PracticeExplanation {
  const choices = input.choices.slice(0, 10).map((choice) => boundedText(choice, 220));
  const option = (index: number | null | undefined): string | null => {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || !choices[index]) return null;
    return `${choiceName(index)}. ${choices[index]}`;
  };
  const selected = option(input.selectedIndex);
  const correct = option(input.correctIndex);
  const explanation = boundedText(input.explanation, 850);
  const draft = [
    'Explain this practice answer briefly. Give the right answer and the key reason, then point out the mistake in my choice if I picked the wrong one. If no answer key is shown, solve it independently and say if you are unsure.',
    '',
    `Question: ${boundedText(input.question, 1150)}`,
    ...choices.flatMap((choice, index) => choice ? [`${choiceName(index)}. ${choice}`] : []),
    `My choice: ${selected || 'No option selected.'}`,
    `Official correct answer: ${correct || 'Not provided.'}`,
    ...(explanation ? [`Official explanation: ${explanation}`] : []),
  ].join('\n');

  return { kind: 'boardly-practice-explanation', draft: boundedText(draft, MAX_DRAFT_LENGTH), returnTo: safeResultPath(input.returnTo) };
}

export function readPracticeMentorHandoff(state: unknown): PracticeExplanation | null {
  if (!state || typeof state !== 'object') return null;
  const value = state as Partial<PracticeExplanation>;
  if (value.kind !== 'boardly-practice-explanation' || typeof value.draft !== 'string' ||
      !value.draft.trim() || value.draft.length > MAX_DRAFT_LENGTH) return null;
  return { kind: value.kind, draft: value.draft.trim(), returnTo: safeResultPath(value.returnTo) };
}

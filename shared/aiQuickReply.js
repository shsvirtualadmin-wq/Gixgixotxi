/**
 * Keep visible Quick answers small even if the model ignores the depth prompt.
 * Preserve complete LaTeX and inline code chunks rather than cutting delimiters.
 */
function compact(text, wordLimit, charLimit) {
  if (typeof text !== 'string') return text;
  const value = text.trim();
  const protectedSpans = /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|(?<!\\)\$(?:\\.|[^$\n])+?\$|`[^`\n]+`/g;
  let used = 0;
  let end = 0;
  let cursor = 0;
  const appendWords = (textEnd) => {
    for (const token of value.slice(cursor, textEnd).matchAll(/\S+/g)) {
      const nextEnd = cursor + token.index + token[0].length;
      if (used >= wordLimit || nextEnd > charLimit) {
        // A single long first word can still be previewed.
        if (!end) end = charLimit;
        return false;
      }
      used += 1;
      end = nextEnd;
    }
    return true;
  };
  const prefix = () => `${value.slice(0, end).trimEnd()}…`;
  for (const match of value.matchAll(protectedSpans)) {
    if (!appendWords(match.index)) return prefix();
    const nextEnd = match.index + match[0].length;
    if (used >= wordLimit || (end > 0 && nextEnd > charLimit)) return prefix();
    // A standalone expression can exceed the usual prose limit; keep it intact.
    used += 1;
    end = nextEnd;
    cursor = nextEnd;
  }
  return appendWords(value.length) ? value : prefix();
}

export function compactQuickMentorReply(payload, depthId, quizSize = 3) {
  if (depthId !== 0 || !payload || typeof payload !== 'object') return payload;
  const { spoken, ...fields } = payload;
  const compactSteps = (steps, maxItems, words, chars) => (steps || [])
    .slice(0, maxItems)
    .map((step) => compact(step, words, chars));
  const quickSpoken = compact(spoken, 55, 420);

  switch (fields.type) {
    case 'doubt': {
      const { note: ignored, ...answerFields } = fields;
      return { ...answerFields, answer: compact(fields.answer, 32, 280),
        steps: compactSteps(fields.steps, 1, 22, 180), spoken: quickSpoken };
    }
    case 'mcq':
      return { ...fields, questions: (fields.questions || []).slice(0, quizSize || 3).map((q) => ({
        ...q, why: compact(q.why, 15, 140),
      })), spoken: quickSpoken };
    case 'plan': {
      const { subtitle: ignored, ...planFields } = fields;
      return { ...planFields, question: compact(fields.question, 24, 180),
        days: (fields.days || []).slice(0, 7).map((day) => ({ ...day, task: compact(day.task, 15, 135) })),
        spoken: quickSpoken };
    }
    case 'concept':
      return { ...fields, bigIdea: compact(fields.bigIdea, 18, 155), analogy: compact(fields.analogy, 15, 140),
        points: compactSteps(fields.points, 3, 10, 95), commonMistake: compact(fields.commonMistake, 12, 110),
        checkQuestion: compact(fields.checkQuestion, 12, 110), checkAnswer: compact(fields.checkAnswer, 12, 110),
        spoken: quickSpoken };
    case 'admission':
      return { ...fields, summary: compact(fields.summary, 32, 255),
        steps: compactSteps(fields.steps, 3, 12, 110), spoken: quickSpoken };
    case 'visual':
      return { ...fields, answer: compact(fields.answer, 30, 245),
        steps: compactSteps(fields.steps, 3, 16, 140), spoken: quickSpoken };
    case 'redirect':
      return { ...fields, message: compact(fields.message, 26, 220), spoken: quickSpoken };
    default:
      return payload;
  }
}

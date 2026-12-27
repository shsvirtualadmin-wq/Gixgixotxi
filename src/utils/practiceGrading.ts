/**
 * Normalizes any format of correct answer (index 0..3, letter 'A'..'D', or exact option text)
 * to a standardized zero-based index and trimmed option text.
 */
export function normalizeCorrectAnswer(
  rawCorrect: unknown,
  options: string[]
): { correctIndex: number; correctText: string } | null {
  if (!Array.isArray(options) || options.length < 2) return null;

  // 1. Direct number index (0 <= idx < options.length)
  if (typeof rawCorrect === 'number' && Number.isInteger(rawCorrect)) {
    if (rawCorrect >= 0 && rawCorrect < options.length) {
      return {
        correctIndex: rawCorrect,
        correctText: String(options[rawCorrect] || '').trim(),
      };
    }
  }

  // 2. String representation
  if (typeof rawCorrect === 'string') {
    const trimmed = rawCorrect.trim();
    if (!trimmed) return null;

    // Check if it's a numeric string e.g. "0", "1", "2", "3" that isn't one of the options
    const asNum = Number(trimmed);
    if (
      !isNaN(asNum) &&
      Number.isInteger(asNum) &&
      asNum >= 0 &&
      asNum < options.length &&
      !options.includes(trimmed)
    ) {
      return {
        correctIndex: asNum,
        correctText: String(options[asNum] || '').trim(),
      };
    }

    // Check letter e.g. "A", "B", "C", "D"
    const upper = trimmed.toUpperCase();
    const letterMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
    if (letterMap[upper] !== undefined && letterMap[upper] < options.length && !options.includes(trimmed)) {
      const idx = letterMap[upper];
      return {
        correctIndex: idx,
        correctText: String(options[idx] || '').trim(),
      };
    }

    // Check exact text matching one of the options
    const norm = (s: string) => s.trim().replace(/\s+/g, ' ');
    const targetNorm = norm(trimmed);
    const matches = options.flatMap((opt, index) => norm(String(opt || '')) === targetNorm ? [index] : []);
    const textIdx = matches.length === 1 ? matches[0] : -1;
    if (textIdx !== -1) {
      return {
        correctIndex: textIdx,
        correctText: String(options[textIdx] || '').trim(),
      };
    }
  }

  return null;
}

/** Check validity and grade the chosen original index against the frozen mapping. */
export function gradeSelectedIndex(selected: unknown, correctOriginalIndex: number, optionsLength: number, mapping?: number[]): boolean | null {
  if (typeof selected !== 'number' || !Number.isInteger(selected) || selected < 0 || selected >= optionsLength) return null;
  if (mapping?.length && mapping.length !== optionsLength) throw new Error('Question option mapping is incomplete.');
  if (mapping?.length && (new Set(mapping).size !== optionsLength || mapping.some(index => !Number.isInteger(index) || index < 0 || index >= optionsLength))) {
    throw new Error('Question option mapping is invalid.');
  }
  return (mapping?.length ? mapping[selected] : selected) === correctOriginalIndex;
}
export function answeredQuestionIds(questions: ReadonlyArray<{ id: string; options: string[] }>, answers: Readonly<Record<string,number>>): string[] {
  return [...new Set(questions.flatMap((question,index) => gradeSelectedIndex(answers[String(index)], -1, question.options.length) !== null && question.id ? [question.id] : []))];
}

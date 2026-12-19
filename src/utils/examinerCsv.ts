import type { AmbassadorTestQuestion } from '../services/ambassadorTestService';

/**
 * Parses CSV text on the frontend into validated JSON question rows.
 * Supported headers:
 *   question, optionA, optionB, optionC, optionD, correctOption (A/B/C/D or 1–4) or correctIndex (0–3), explanation, topic, difficulty
 */
export function parseAmbassadorQuestionsCsv(csvText: string): {
  questions: AmbassadorTestQuestion[];
  errors: string[];
} {
  const questions: AmbassadorTestQuestion[] = [];
  const errors: string[] = [];

  if (!csvText || !csvText.trim()) {
    return { questions, errors: ['No question data provided.'] };
  }

  const parseCsvRows = (text: string): string[][] | null => {
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentCell = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const nextChar = text[i + 1];

      if (inQuotes) {
        if (char === '"' && nextChar === '"') {
          currentCell += '"';
          i++;
        } else if (char === '"') {
          inQuotes = false;
        } else {
          currentCell += char;
        }
      } else {
        if (char === '"') {
          inQuotes = true;
        } else if (char === ',') {
          currentRow.push(currentCell.trim());
          currentCell = '';
        } else if (char === '\n' || char === '\r') {
          if (char === '\r' && nextChar === '\n') i++;
          currentRow.push(currentCell.trim());
          if (currentRow.some((c) => c.length > 0)) {
            rows.push(currentRow);
          }
          currentRow = [];
          currentCell = '';
        } else {
          currentCell += char;
        }
      }
    }
    if (inQuotes) return null;
    if (currentCell.length > 0 || currentRow.length > 0) {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) {
        rows.push(currentRow);
      }
    }
    return rows;
  };

  const rawRows = parseCsvRows(csvText.replace(/^\uFEFF/, ''));
  if (!rawRows) return { questions, errors: ['CSV has an unclosed quoted field.'] };
  if (rawRows.length === 0) {
    return { questions, errors: ['No valid rows found.'] };
  }

  const firstRowLower = rawRows[0].map((c) => c.toLowerCase());
  const hasHeader =
    ['question', 'questiontext', 'prompt', 'q', 'stem'].includes(firstRowLower[0].replace(/[^a-z]/g, '')) &&
    ['optiona', 'a', 'opt1', 'choicea', 'option1'].includes((firstRowLower[1] ?? '').replace(/[^a-z0-9]/g, ''));

  const startIdx = hasHeader ? 1 : 0;
  const answerHeader = (firstRowLower[5] ?? '').replace(/[^a-z]/g, '');
  // A zero is unambiguous for unlabelled legacy files; explicit headers take precedence.
  const zeroBased = hasHeader
    ? answerHeader === 'correctindex'
    : rawRows.some((row) => row[5]?.trim() === '0');

  for (let i = startIdx; i < rawRows.length; i++) {
    const row = rawRows[i];
    const rowNum = i + 1;

    if (row.length < 6) {
      errors.push(
        `Row ${rowNum}: Expected at least 6 columns (Question, Option A, Option B, Option C, Option D, Correct Answer), found ${row.length}.`
      );
      continue;
    }

    const [qText, optA, optB, optC, optD, rawCorrect, explanation, topic, rawDifficulty] = row;

    if (!qText) {
      errors.push(`Row ${rowNum}: Question text is empty.`);
      continue;
    }
    if (!optA || !optB || !optC || !optD) {
      errors.push(`Row ${rowNum}: All 4 options (A, B, C, D) are required.`);
      continue;
    }

    let correctIndex = -1;
    const cleanCorrect = (rawCorrect || '').trim().toUpperCase();
    if (/^(?:OPTION )?[ABCD]$/.test(cleanCorrect)) {
      correctIndex = 'ABCD'.indexOf(cleanCorrect.slice(-1));
    } else if (/^[0-4]$/.test(cleanCorrect)) {
      correctIndex = Number(cleanCorrect) - (zeroBased ? 0 : 1);
    } else {
      const matches = [optA, optB, optC, optD].map((option) => option.toUpperCase() === cleanCorrect);
      if (matches.filter(Boolean).length === 1) correctIndex = matches.indexOf(true);
    }

    if (correctIndex < 0 || correctIndex > 3) {
      errors.push(`Row ${rowNum}: Invalid correct answer "${rawCorrect}". Use A, B, C, or D, or the numbering indicated by the header.`);
      continue;
    }

    let difficulty: 'easy' | 'medium' | 'hard' = 'medium';
    const dLower = (rawDifficulty || '').trim().toLowerCase();
    if (dLower === 'easy' || dLower === 'medium' || dLower === 'hard') {
      difficulty = dLower;
    }

    questions.push({
      id: `q_${i}_${Math.random().toString(36).slice(2, 7)}`,
      position: questions.length,
      question: qText,
      options: [optA, optB, optC, optD],
      correctIndex,
      explanation: explanation || undefined,
      topic: topic || undefined,
      difficulty,
    });
  }

  if (questions.length === 0 && errors.length === 0) errors.push('No question rows found after the header.');
  return { questions, errors };
}

// Spreadsheet applications may interpret text cells as formulas.
export function examinerCsvCell(value: unknown): string {
  let cell = String(value ?? '');
  if (typeof value === 'string' && /^[\s\uFEFF]*[=+\-@]/.test(cell)) cell = "'" + cell;
  return '"' + cell.replace(/"/g, '""') + '"';
}

const PAGE_SIZE = 50;

export function readExaminerResultPage(params, now = Date.now()) {
  if (!params.has('page')) return null;
  const rawPage = Number(params.get('page'));
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage <= 10000 ? rawPage : 1;
  const suppliedCutoff = Number(params.get('through'));
  const through = Number.isSafeInteger(suppliedCutoff) && suppliedCutoff > 0
    ? Math.min(suppliedCutoff, now)
    : now;
  return { page, offset: (page - 1) * PAGE_SIZE, size: PAGE_SIZE, through };
}

const RANK_ORDER = 'percentage DESC, score DESC, time_taken_seconds ASC, created_at ASC, id ASC';
export async function readExaminerResults(db, testId, { page, offset, size, through }) {
  const [attempts, count, grades] = await Promise.all([
    db.prepare(`
      SELECT ta.id, ta.test_id AS testId, ta.test_title AS testTitle, ta.subject,
             ta.user_uid AS userUid, ta.user_name AS userName, ta.user_avatar AS userAvatar,
             ta.score, ta.total_questions AS totalQuestions, ta.percentage,
             ta.time_taken_seconds AS timeTakenSeconds, ta.created_at AS createdAt,
             ur.email AS userEmail
      FROM (
        SELECT * FROM test_attempts WHERE test_id = ?1 AND created_at < ?2
        ORDER BY ${RANK_ORDER} LIMIT ?3 OFFSET ?4
      ) ta LEFT JOIN user_roles ur ON ur.uid = ta.user_uid
      ORDER BY ta.percentage DESC, ta.score DESC, ta.time_taken_seconds ASC, ta.created_at ASC, ta.id ASC`
    ).bind(testId, through, size, offset).all(),
    db.prepare('SELECT COUNT(*) AS total FROM test_attempts WHERE test_id = ?1 AND created_at < ?2')
      .bind(testId, through).first(),
    // Only data needed for diagnostics. Never return correct options or individual selected answers.
    db.prepare(`
      SELECT aa.attempt_id AS attemptId, tq.id, tq.position, tq.question_text AS question, aa.is_correct AS isCorrect
      FROM (
        SELECT id FROM test_attempts WHERE test_id = ?1 AND created_at < ?2
        ORDER BY ${RANK_ORDER} LIMIT ?3 OFFSET ?4
      ) page_rows
      JOIN attempt_answers aa ON aa.attempt_id = page_rows.id AND aa.test_id = ?1
      JOIN test_questions tq ON tq.id = aa.question_id AND tq.test_id = ?1`
    ).bind(testId, through, size, offset).all(),
  ]);
  const catalog = new Map();
  const byAttempt = new Map();
  for (const grade of grades.results || []) {
    if (!catalog.has(grade.id)) catalog.set(grade.id, { id: grade.id, position: grade.position, question: grade.question });
    const entries = byAttempt.get(grade.attemptId) || [];
    entries.push([grade.id, grade.isCorrect === 1]);
    byAttempt.set(grade.attemptId, entries);
  }
  const total = Number(count?.total ?? 0);
  return {
    rows: (attempts.results || []).map((row, i) => ({ ...row, rank: offset + i + 1, questionResults: byAttempt.get(row.id) ?? [] })),
    questionCatalog: [...catalog.values()],
    total,
    through,
    nextPage: offset + size < total ? page + 1 : null,
  };
}

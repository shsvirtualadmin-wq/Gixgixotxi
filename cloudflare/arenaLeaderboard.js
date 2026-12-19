// Include every valid attempt from a public test before ranking users. Limiting
// attempts before aggregation biases both the percentages and the finalists.
export const ARENA_GLOBAL_LEADERBOARD_SQL = `
  WITH valid_attempts AS (
    SELECT a.id, a.test_title, a.user_uid, a.user_name, a.user_avatar,
           a.score, a.total_questions, a.created_at
      FROM test_attempts a
      JOIN captain_tests t ON t.id = a.test_id
     WHERE t.visibility = 'public' AND trim(a.user_uid) <> ''
       AND a.total_questions > 0 AND a.score >= 0 AND a.score <= a.total_questions
  ), ranked AS (
    SELECT SUM(score) AS totalScore, SUM(total_questions) AS totalQuestions,
           COUNT(*) AS testsCompleted, user_uid AS uid
      FROM valid_attempts
     GROUP BY user_uid
     ORDER BY (100.0 * SUM(score) / SUM(total_questions)) DESC,
              SUM(total_questions) DESC, user_uid ASC
     LIMIT ?1
  )
  SELECT r.*, 100.0 * r.totalScore / r.totalQuestions AS percentage,
         a.user_name AS userName, a.user_avatar AS userAvatar,
         a.test_title AS lastTestTitle, a.created_at AS updatedAt, u.email AS userEmail
    FROM ranked r
    JOIN test_attempts a ON a.id = (
      SELECT recent.id FROM test_attempts recent JOIN captain_tests test ON test.id = recent.test_id
       WHERE recent.user_uid = r.uid AND test.visibility = 'public'
         AND recent.total_questions > 0 AND recent.score >= 0 AND recent.score <= recent.total_questions
       ORDER BY recent.created_at DESC, recent.id ASC LIMIT 1
    )
    LEFT JOIN user_roles u ON u.uid = r.uid
   ORDER BY percentage DESC, r.totalQuestions DESC, r.uid ASC
`;

export function isRankableArenaScore(score, total) {
  return typeof score === 'number' && typeof total === 'number' &&
    Number.isFinite(score) && Number.isFinite(total) && total > 0 && score >= 0 && score <= total;
}

export function compareArenaAggregates(a, b) {
  return (b.totalScore * a.totalQuestions - a.totalScore * b.totalQuestions) ||
    b.totalQuestions - a.totalQuestions || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0);
}

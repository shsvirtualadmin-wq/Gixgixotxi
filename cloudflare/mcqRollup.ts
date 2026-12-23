import type { D1Database } from '@cloudflare/workers-types';

// Keep this array byte-for-byte aligned with migration 0024_mcq_rollup.sql.
// All statements run in one D1 batch transaction; a durable marker prevents rescanning on cold starts.
export const MCQ_ROLLUP_MIGRATION = [
  `CREATE TABLE IF NOT EXISTS mcq_bank_rollup (
  university_id TEXT NOT NULL, subject TEXT NOT NULL, topic TEXT NOT NULL, difficulty TEXT NOT NULL,
  question_count INTEGER NOT NULL CHECK(question_count >= 0),
  missing_count INTEGER NOT NULL CHECK(missing_count >= 0 AND missing_count <= question_count),
  last_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (university_id, subject, topic, difficulty)
) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS mcq_rollup_state (
  version INTEGER PRIMARY KEY
)`,
  `INSERT INTO mcq_bank_rollup(university_id, subject, topic, difficulty, question_count, missing_count, last_at)
SELECT university_id, subject, topic, difficulty, COUNT(*),
  SUM(CASE WHEN TRIM(COALESCE(explanation, '')) = '' THEN 1 ELSE 0 END), COALESCE(MAX(created_at), '')
FROM mcqs WHERE NOT EXISTS (SELECT 1 FROM mcq_rollup_state WHERE version = 1)
GROUP BY university_id, subject, topic, difficulty
ON CONFLICT(university_id, subject, topic, difficulty) DO UPDATE SET
  question_count = excluded.question_count, missing_count = excluded.missing_count, last_at = excluded.last_at`,
  `CREATE TRIGGER IF NOT EXISTS mcq_rollup_insert_v1 AFTER INSERT ON mcqs BEGIN
  INSERT INTO mcq_bank_rollup(university_id, subject, topic, difficulty, question_count, missing_count, last_at)
  VALUES (NEW.university_id, NEW.subject, NEW.topic, NEW.difficulty, 1, CASE WHEN TRIM(COALESCE(NEW.explanation, '')) = '' THEN 1 ELSE 0 END, COALESCE(NEW.created_at, ''))
  ON CONFLICT(university_id, subject, topic, difficulty) DO UPDATE SET
    question_count = question_count + 1,
    missing_count = missing_count + excluded.missing_count,
    last_at = MAX(last_at, excluded.last_at);
END`,
  `CREATE TRIGGER IF NOT EXISTS mcq_rollup_delete_v1 AFTER DELETE ON mcqs BEGIN
  UPDATE mcq_bank_rollup
    SET question_count = question_count - 1, missing_count = missing_count - (CASE WHEN TRIM(COALESCE(OLD.explanation, '')) = '' THEN 1 ELSE 0 END)
    WHERE university_id = OLD.university_id AND subject = OLD.subject AND topic = OLD.topic AND difficulty = OLD.difficulty;
  DELETE FROM mcq_bank_rollup WHERE university_id = OLD.university_id AND subject = OLD.subject AND topic = OLD.topic AND difficulty = OLD.difficulty AND question_count = 0;
END`,
  `CREATE TRIGGER IF NOT EXISTS mcq_rollup_update_group_v1
AFTER UPDATE OF university_id, subject, topic, difficulty ON mcqs
WHEN NOT (OLD.university_id = NEW.university_id AND OLD.subject = NEW.subject AND OLD.topic = NEW.topic AND OLD.difficulty = NEW.difficulty) BEGIN
  UPDATE mcq_bank_rollup
    SET question_count = question_count - 1, missing_count = missing_count - (CASE WHEN TRIM(COALESCE(OLD.explanation, '')) = '' THEN 1 ELSE 0 END)
    WHERE university_id = OLD.university_id AND subject = OLD.subject AND topic = OLD.topic AND difficulty = OLD.difficulty;
  DELETE FROM mcq_bank_rollup WHERE university_id = OLD.university_id AND subject = OLD.subject AND topic = OLD.topic AND difficulty = OLD.difficulty AND question_count = 0;
  INSERT INTO mcq_bank_rollup(university_id, subject, topic, difficulty, question_count, missing_count, last_at)
  VALUES (NEW.university_id, NEW.subject, NEW.topic, NEW.difficulty, 1, CASE WHEN TRIM(COALESCE(NEW.explanation, '')) = '' THEN 1 ELSE 0 END, COALESCE(NEW.created_at, ''))
  ON CONFLICT(university_id, subject, topic, difficulty) DO UPDATE SET
    question_count = question_count + 1,
    missing_count = missing_count + excluded.missing_count,
    last_at = MAX(last_at, excluded.last_at);
END`,
  `CREATE TRIGGER IF NOT EXISTS mcq_rollup_update_values_v1
AFTER UPDATE OF university_id, subject, topic, difficulty, explanation, created_at ON mcqs
WHEN (OLD.university_id = NEW.university_id AND OLD.subject = NEW.subject AND OLD.topic = NEW.topic AND OLD.difficulty = NEW.difficulty) AND ((CASE WHEN TRIM(COALESCE(OLD.explanation, '')) = '' THEN 1 ELSE 0 END) <> (CASE WHEN TRIM(COALESCE(NEW.explanation, '')) = '' THEN 1 ELSE 0 END) OR COALESCE(OLD.created_at, '') <> COALESCE(NEW.created_at, '')) BEGIN
  UPDATE mcq_bank_rollup
    SET missing_count = missing_count + (CASE WHEN TRIM(COALESCE(NEW.explanation, '')) = '' THEN 1 ELSE 0 END) - (CASE WHEN TRIM(COALESCE(OLD.explanation, '')) = '' THEN 1 ELSE 0 END),
        last_at = MAX(last_at, COALESCE(NEW.created_at, ''))
    WHERE university_id = NEW.university_id AND subject = NEW.subject AND topic = NEW.topic AND difficulty = NEW.difficulty;
END`,
  `INSERT OR IGNORE INTO mcq_rollup_state(version) VALUES (1)`,
] as const;

const initialized = new WeakSet<D1Database>();
const pending = new WeakMap<D1Database, Promise<void>>();

export async function ensureMcqRollup(db: D1Database): Promise<void> {
  if (initialized.has(db)) return;
  const prior = pending.get(db);
  if (prior) return prior;
  const run = (async () => {
    try {
      const marker = await db.prepare('SELECT version FROM mcq_rollup_state WHERE version = 1').first();
      if (marker) { initialized.add(db); return; }
    } catch (err) {
      // Quota, network, permissions, etc. are not missing-schema errors. Never try a migration on them.
      if (!/no such table.*mcq_rollup_state/i.test(String((err as Error)?.message || err))) throw err;
    }
    await db.batch(MCQ_ROLLUP_MIGRATION.map(sql => db.prepare(sql)));
    initialized.add(db);
  })();
  pending.set(db, run);
  try { await run; } finally { pending.delete(db); }
}

export interface McqRollupRow {
  university_id: string;
  subject: string;
  topic: string;
  difficulty: string;
  question_count: number;
  missing_count: number;
  last_at: string;
}

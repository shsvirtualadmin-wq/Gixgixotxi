BEGIN;
CREATE SCHEMA IF NOT EXISTS boardly_mcq;
REVOKE ALL ON SCHEMA boardly_mcq FROM PUBLIC;
CREATE TABLE IF NOT EXISTS boardly_mcq.mcqs (
 id text PRIMARY KEY,
 university_id text NOT NULL,
 university_slug text NOT NULL DEFAULT '',
 import_batch_id text NOT NULL DEFAULT '',
 subject text NOT NULL,
 topic text NOT NULL,
 question text NOT NULL CHECK (length(trim(question)) > 0),
 option_a text NOT NULL, option_b text NOT NULL, option_c text NOT NULL, option_d text NOT NULL,
 correct_answer text NOT NULL CHECK (correct_answer IN ('A','B','C','D')),
 explanation text NOT NULL DEFAULT '',
 difficulty text NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy','medium','hard')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (length(trim(id)) > 0 AND length(trim(university_id)) > 0)
);
ALTER TABLE boardly_mcq.mcqs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON boardly_mcq.mcqs FROM PUBLIC;
CREATE INDEX IF NOT EXISTS mcqs_bank_order ON boardly_mcq.mcqs (university_id, created_at DESC, id);
CREATE INDEX IF NOT EXISTS mcqs_chapter_order ON boardly_mcq.mcqs (university_id, subject, topic, created_at DESC, id);
CREATE INDEX IF NOT EXISTS mcqs_bank_difficulty ON boardly_mcq.mcqs (university_id, subject, difficulty, id);
CREATE INDEX IF NOT EXISTS mcqs_import_batch ON boardly_mcq.mcqs (import_batch_id);
COMMIT;
SELECT count(*) AS questions FROM boardly_mcq.mcqs;

-- Additive only. Existing provider MCQs, bank and question IDs stay untouched.
BEGIN;
ALTER TABLE boardly_mcq.banks ADD COLUMN canonical_university_id text UNIQUE;
GRANT INSERT(canonical_university_id) ON boardly_mcq.banks TO boardly_mcq_runtime;
ALTER TABLE boardly_mcq.topic_rollup ADD COLUMN missing_count bigint NOT NULL DEFAULT 0 CHECK(missing_count>=0);
UPDATE boardly_mcq.topic_rollup t SET missing_count=(SELECT COUNT(*) FROM boardly_mcq.mcqs m WHERE m.university_id=t.bank_id AND m.subject=t.subject AND m.topic=t.topic AND m.difficulty=t.difficulty AND TRIM(COALESCE(m.explanation,''))='');
CREATE OR REPLACE FUNCTION boardly_mcq.refresh_rollup() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, boardly_mcq AS $$
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN
    UPDATE boardly_mcq.topic_rollup SET question_count=question_count-1,
      missing_count=missing_count-(CASE WHEN TRIM(COALESCE(OLD.explanation,''))='' THEN 1 ELSE 0 END)
      WHERE bank_id=OLD.university_id AND subject=OLD.subject AND topic=OLD.topic AND difficulty=OLD.difficulty;
    DELETE FROM boardly_mcq.topic_rollup WHERE bank_id=OLD.university_id AND question_count=0;
    UPDATE boardly_mcq.banks SET question_count=question_count-1, version=version+1, updated_at=clock_timestamp() WHERE id=OLD.university_id;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    INSERT INTO boardly_mcq.topic_rollup(bank_id,subject,topic,difficulty,question_count,missing_count)
      VALUES(NEW.university_id,NEW.subject,NEW.topic,NEW.difficulty,1,CASE WHEN TRIM(COALESCE(NEW.explanation,''))='' THEN 1 ELSE 0 END)
      ON CONFLICT(bank_id,subject,topic,difficulty) DO UPDATE SET question_count=boardly_mcq.topic_rollup.question_count+1,
      missing_count=boardly_mcq.topic_rollup.missing_count+EXCLUDED.missing_count;
    UPDATE boardly_mcq.banks SET question_count=question_count+1, version=version+1, updated_at=clock_timestamp() WHERE id=NEW.university_id;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION boardly_mcq.refresh_rollup() FROM PUBLIC;
-- A durable immutable allocation record is necessary: a committed shard may lose
-- its HTTP response. Never route a retry to another store.
CREATE TABLE boardly_mcq.unified_import_chunks (
  batch_id text NOT NULL, row_offset integer NOT NULL, university_id text NOT NULL,
  payload_hash text NOT NULL CHECK(length(payload_hash)=64),
  destinations jsonb NOT NULL CHECK(jsonb_typeof(destinations)='array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(batch_id,row_offset)
);
CREATE TABLE boardly_mcq.unified_import_daily (
  utc_day date PRIMARY KEY, d1_reserved integer NOT NULL DEFAULT 0 CHECK(d1_reserved>=0)
);
ALTER TABLE boardly_mcq.unified_import_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE boardly_mcq.unified_import_daily ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON boardly_mcq.unified_import_chunks TO boardly_mcq_runtime;
GRANT SELECT,INSERT,UPDATE(d1_reserved) ON boardly_mcq.unified_import_daily TO boardly_mcq_runtime;
CREATE POLICY unified_chunks_runtime ON boardly_mcq.unified_import_chunks FOR ALL TO boardly_mcq_runtime USING (EXISTS(SELECT 1 FROM boardly_mcq.storage_gate WHERE state='active' AND provider='neon')) WITH CHECK (EXISTS(SELECT 1 FROM boardly_mcq.storage_gate WHERE state='active' AND provider='neon'));
CREATE POLICY unified_daily_runtime ON boardly_mcq.unified_import_daily FOR ALL TO boardly_mcq_runtime USING (EXISTS(SELECT 1 FROM boardly_mcq.storage_gate WHERE state='active' AND provider='neon')) WITH CHECK (EXISTS(SELECT 1 FROM boardly_mcq.storage_gate WHERE state='active' AND provider='neon'));
COMMIT;

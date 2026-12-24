-- Apply to each dedicated, EMPTY MCQ project only, with its owner role.
-- No credentials are created here. Provision LOGIN securely separately.
-- Keep gate staging until Hyperdrive/role and app tests have passed.
BEGIN;
SET LOCAL search_path = pg_catalog, boardly_mcq;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM boardly_mcq.mcqs LIMIT 1) THEN
    RAISE EXCEPTION 'MCQ provider must be empty for initial setup';
  END IF;
END $$;
CREATE ROLE boardly_mcq_runtime NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE TABLE boardly_mcq.storage_gate (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  state text NOT NULL CHECK (state IN ('staging','active')),
  provider text CHECK (provider IN ('neon','supabase')),
  CHECK (state = 'staging' OR provider IS NOT NULL)
);
INSERT INTO boardly_mcq.storage_gate(singleton,state) VALUES(true,'staging');
CREATE TABLE boardly_mcq.banks (
  id text PRIMARY KEY CHECK (id ~ '^ext-(neon|supabase)-[a-z0-9][a-z0-9-]{2,62}$'),
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
  university_slug text NOT NULL CHECK(length(university_slug) BETWEEN 1 AND 80),
  question_count bigint NOT NULL DEFAULT 0 CHECK(question_count>=0),
  version bigint NOT NULL DEFAULT 0 CHECK(version>=0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE boardly_mcq.mcqs ADD CONSTRAINT mcqs_bank_fk FOREIGN KEY (university_id) REFERENCES boardly_mcq.banks(id);
ALTER TABLE boardly_mcq.mcqs ADD CONSTRAINT mcqs_external_id CHECK (id ~ '^ext-(neon|supabase)-q-[0-9a-f]{32}$');
CREATE TABLE boardly_mcq.topic_rollup (
  bank_id text NOT NULL REFERENCES boardly_mcq.banks(id),
  subject text NOT NULL,
  topic text NOT NULL,
  difficulty text NOT NULL CHECK(difficulty IN ('easy','medium','hard')),
  question_count bigint NOT NULL CHECK(question_count>=0),
  PRIMARY KEY(bank_id,subject,topic,difficulty)
);
CREATE TABLE boardly_mcq.reports (
  id text PRIMARY KEY,
  mcq_id text NOT NULL REFERENCES boardly_mcq.mcqs(id),
  bank_id text NOT NULL REFERENCES boardly_mcq.banks(id),
  comment text NOT NULL CHECK(length(comment)<=2000),
  reason text NOT NULL CHECK(length(reason)<=120),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','dismissed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reports_by_bank ON boardly_mcq.reports(bank_id, status, created_at DESC);
-- Rollups and versions are maintained in the same transaction as the question.
-- Security-definer function contains only schema-qualified, fixed statements;
-- runtime cannot invoke it directly or mutate rollup/version fields itself.
CREATE FUNCTION boardly_mcq.refresh_rollup() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, boardly_mcq AS $$
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN
    UPDATE boardly_mcq.topic_rollup SET question_count=question_count-1
      WHERE bank_id=OLD.university_id AND subject=OLD.subject AND topic=OLD.topic AND difficulty=OLD.difficulty;
    DELETE FROM boardly_mcq.topic_rollup WHERE bank_id=OLD.university_id AND question_count=0;
    UPDATE boardly_mcq.banks SET question_count=question_count-1, version=version+1, updated_at=clock_timestamp()
      WHERE id=OLD.university_id;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    INSERT INTO boardly_mcq.topic_rollup(bank_id,subject,topic,difficulty,question_count)
      VALUES(NEW.university_id,NEW.subject,NEW.topic,NEW.difficulty,1)
      ON CONFLICT(bank_id,subject,topic,difficulty) DO UPDATE SET question_count=boardly_mcq.topic_rollup.question_count+1;
    UPDATE boardly_mcq.banks SET question_count=question_count+1, version=version+1, updated_at=clock_timestamp()
      WHERE id=NEW.university_id;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION boardly_mcq.refresh_rollup() FROM PUBLIC;
CREATE TRIGGER mcqs_rollup AFTER INSERT OR UPDATE OR DELETE ON boardly_mcq.mcqs
FOR EACH ROW EXECUTE FUNCTION boardly_mcq.refresh_rollup();
ALTER TABLE boardly_mcq.storage_gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE boardly_mcq.banks ENABLE ROW LEVEL SECURITY;
ALTER TABLE boardly_mcq.topic_rollup ENABLE ROW LEVEL SECURITY;
ALTER TABLE boardly_mcq.reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA boardly_mcq FROM PUBLIC;
GRANT USAGE ON SCHEMA boardly_mcq TO boardly_mcq_runtime;
GRANT SELECT ON boardly_mcq.storage_gate TO boardly_mcq_runtime;
CREATE POLICY runtime_gate_read ON boardly_mcq.storage_gate FOR SELECT TO boardly_mcq_runtime USING(true);
GRANT SELECT, INSERT (id,name,university_slug) ON boardly_mcq.banks TO boardly_mcq_runtime;
GRANT SELECT ON boardly_mcq.topic_rollup TO boardly_mcq_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON boardly_mcq.mcqs TO boardly_mcq_runtime;
GRANT SELECT, INSERT, UPDATE(status) ON boardly_mcq.reports TO boardly_mcq_runtime;
CREATE POLICY runtime_banks ON boardly_mcq.banks FOR ALL TO boardly_mcq_runtime
 USING (EXISTS(SELECT 1 FROM boardly_mcq.storage_gate g WHERE g.state='active' AND banks.id LIKE 'ext-'||g.provider||'-%'))
 WITH CHECK (EXISTS(SELECT 1 FROM boardly_mcq.storage_gate g WHERE g.state='active' AND banks.id LIKE 'ext-'||g.provider||'-%'));
CREATE POLICY runtime_topics ON boardly_mcq.topic_rollup FOR SELECT TO boardly_mcq_runtime
 USING (EXISTS(SELECT 1 FROM boardly_mcq.storage_gate g WHERE g.state='active' AND topic_rollup.bank_id LIKE 'ext-'||g.provider||'-%'));
CREATE POLICY runtime_mcqs ON boardly_mcq.mcqs FOR ALL TO boardly_mcq_runtime
 USING (EXISTS(SELECT 1 FROM boardly_mcq.storage_gate g WHERE g.state='active' AND mcqs.university_id LIKE 'ext-'||g.provider||'-%' AND mcqs.id LIKE 'ext-'||g.provider||'-q-%'))
 WITH CHECK (EXISTS(SELECT 1 FROM boardly_mcq.storage_gate g WHERE g.state='active' AND mcqs.university_id LIKE 'ext-'||g.provider||'-%' AND mcqs.id LIKE 'ext-'||g.provider||'-q-%'));
CREATE POLICY runtime_reports ON boardly_mcq.reports FOR ALL TO boardly_mcq_runtime
 USING (EXISTS(SELECT 1 FROM boardly_mcq.storage_gate g WHERE g.state='active' AND reports.bank_id LIKE 'ext-'||g.provider||'-%' AND reports.mcq_id LIKE 'ext-'||g.provider||'-q-%'))
 WITH CHECK (EXISTS(SELECT 1 FROM boardly_mcq.storage_gate g WHERE g.state='active' AND reports.bank_id LIKE 'ext-'||g.provider||'-%' AND reports.mcq_id LIKE 'ext-'||g.provider||'-q-%'));
COMMIT;

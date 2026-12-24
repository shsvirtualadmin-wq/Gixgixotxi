-- Apply only to Boardly's dedicated empty libSQL database.
-- The app uses a database-scoped, table-restricted token; the owner alone controls the gate.
BEGIN;
CREATE TABLE storage_gate(singleton INTEGER PRIMARY KEY CHECK(singleton=1),state TEXT NOT NULL CHECK(state IN('staging','active')),provider TEXT NOT NULL CHECK(provider='turso'));
INSERT INTO storage_gate VALUES(1,'staging','turso');
CREATE TABLE mcq_banks(canonical_university_id TEXT PRIMARY KEY, university_slug TEXT NOT NULL, name TEXT NOT NULL, question_count INTEGER NOT NULL DEFAULT 0 CHECK(question_count>=0), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE mcq_questions(id TEXT PRIMARY KEY CHECK(length(id)=44 AND substr(id,1,12)='ext-turso-q-'),university_id TEXT NOT NULL REFERENCES mcq_banks(canonical_university_id),university_slug TEXT NOT NULL,import_batch_id TEXT NOT NULL,subject TEXT NOT NULL,topic TEXT NOT NULL,question TEXT NOT NULL,option_a TEXT NOT NULL,option_b TEXT NOT NULL,option_c TEXT NOT NULL,option_d TEXT NOT NULL,correct_answer TEXT NOT NULL CHECK(correct_answer IN('A','B','C','D')),explanation TEXT NOT NULL DEFAULT '',difficulty TEXT NOT NULL CHECK(difficulty IN('easy','medium','hard')),created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX mcq_questions_bank_order ON mcq_questions(university_id,created_at DESC,id);
CREATE INDEX mcq_questions_chapter_order ON mcq_questions(university_id,subject,topic,created_at DESC,id);
CREATE INDEX mcq_questions_difficulty ON mcq_questions(university_id,subject,difficulty,id);
CREATE TABLE mcq_topics(university_id TEXT NOT NULL REFERENCES mcq_banks(canonical_university_id),subject TEXT NOT NULL,topic TEXT NOT NULL,difficulty TEXT NOT NULL,question_count INTEGER NOT NULL CHECK(question_count>=0),missing_count INTEGER NOT NULL CHECK(missing_count>=0),last_at TEXT NOT NULL, PRIMARY KEY(university_id,subject,topic,difficulty));
CREATE TRIGGER mcq_bank_gate_insert BEFORE INSERT ON mcq_banks BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM storage_gate WHERE singleton=1 AND provider='turso' AND state='active') THEN RAISE(ABORT,'storage is staging') END;END;
CREATE TRIGGER mcq_question_gate_insert BEFORE INSERT ON mcq_questions BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM storage_gate WHERE singleton=1 AND provider='turso' AND state='active') THEN RAISE(ABORT,'storage is staging') END; SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM mcq_banks WHERE canonical_university_id=NEW.university_id) THEN RAISE(ABORT,'bank is missing') END; END;
CREATE TRIGGER mcq_question_gate_update BEFORE UPDATE ON mcq_questions BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM storage_gate WHERE singleton=1 AND provider='turso' AND state='active') OR NEW.id<>OLD.id THEN RAISE(ABORT,'storage closed or immutable ID') END; SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM mcq_banks WHERE canonical_university_id=NEW.university_id) THEN RAISE(ABORT,'bank is missing') END;END;
CREATE TRIGGER mcq_question_gate_delete BEFORE DELETE ON mcq_questions BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM storage_gate WHERE singleton=1 AND provider='turso' AND state='active') THEN RAISE(ABORT,'storage is staging') END;END;
CREATE TRIGGER mcq_question_rollup_insert AFTER INSERT ON mcq_questions BEGIN
 INSERT INTO mcq_topics VALUES(NEW.university_id,NEW.subject,NEW.topic,NEW.difficulty,1,CASE WHEN trim(NEW.explanation)='' THEN 1 ELSE 0 END,NEW.created_at)
 ON CONFLICT(university_id,subject,topic,difficulty) DO UPDATE SET question_count=question_count+1,missing_count=missing_count+excluded.missing_count,last_at=max(last_at,excluded.last_at);
 UPDATE mcq_banks SET question_count=question_count+1,updated_at=NEW.updated_at WHERE canonical_university_id=NEW.university_id;
END;
CREATE TRIGGER mcq_question_rollup_delete AFTER DELETE ON mcq_questions BEGIN
 UPDATE mcq_topics SET question_count=question_count-1,missing_count=missing_count-(CASE WHEN trim(OLD.explanation)='' THEN 1 ELSE 0 END) WHERE university_id=OLD.university_id AND subject=OLD.subject AND topic=OLD.topic AND difficulty=OLD.difficulty;
 DELETE FROM mcq_topics WHERE university_id=OLD.university_id AND subject=OLD.subject AND topic=OLD.topic AND difficulty=OLD.difficulty AND question_count=0;
 UPDATE mcq_banks SET question_count=question_count-1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE canonical_university_id=OLD.university_id;
END;
CREATE TRIGGER mcq_question_rollup_update AFTER UPDATE ON mcq_questions BEGIN
 UPDATE mcq_topics SET question_count=question_count-1,missing_count=missing_count-(CASE WHEN trim(OLD.explanation)='' THEN 1 ELSE 0 END) WHERE university_id=OLD.university_id AND subject=OLD.subject AND topic=OLD.topic AND difficulty=OLD.difficulty;
 DELETE FROM mcq_topics WHERE university_id=OLD.university_id AND subject=OLD.subject AND topic=OLD.topic AND difficulty=OLD.difficulty AND question_count=0;
 UPDATE mcq_banks SET question_count=question_count-1,updated_at=NEW.updated_at WHERE canonical_university_id=OLD.university_id;
 INSERT INTO mcq_topics VALUES(NEW.university_id,NEW.subject,NEW.topic,NEW.difficulty,1,CASE WHEN trim(NEW.explanation)='' THEN 1 ELSE 0 END,NEW.created_at)
 ON CONFLICT(university_id,subject,topic,difficulty) DO UPDATE SET question_count=question_count+1,missing_count=missing_count+excluded.missing_count,last_at=max(last_at,excluded.last_at);
 UPDATE mcq_banks SET question_count=question_count+1,updated_at=NEW.updated_at WHERE canonical_university_id=NEW.university_id;
END;
COMMIT;

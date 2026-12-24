-- Run only on the dedicated boardly-mcq-bank TiDB Starter instance, as owner.
CREATE DATABASE IF NOT EXISTS boardly_mcq CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE TABLE IF NOT EXISTS boardly_mcq.control (id TINYINT PRIMARY KEY, state VARCHAR(12) NOT NULL, revision BIGINT UNSIGNED NOT NULL DEFAULT 0);
INSERT INTO boardly_mcq.control(id,state,revision) VALUES(1,'staging',0) ON DUPLICATE KEY UPDATE id=id;
CREATE TABLE IF NOT EXISTS boardly_mcq.questions (id VARCHAR(64) PRIMARY KEY, university_id VARCHAR(160) NOT NULL, university_slug VARCHAR(160) NOT NULL, import_batch_id VARCHAR(100) NOT NULL, subject VARCHAR(128) NOT NULL, topic VARCHAR(255) NOT NULL, difficulty VARCHAR(16) NOT NULL, question TEXT NOT NULL, option_a TEXT NOT NULL, option_b TEXT NOT NULL, option_c TEXT NOT NULL, option_d TEXT NOT NULL, correct_answer CHAR(1) NOT NULL, explanation TEXT NOT NULL, created_at VARCHAR(32) NOT NULL, INDEX idx_uni_created(university_id,created_at,id), INDEX idx_uni_chapter(university_id,subject,topic,difficulty,created_at,id));
CREATE TABLE IF NOT EXISTS boardly_mcq.topic_rollup (university_id VARCHAR(160) NOT NULL, subject VARCHAR(128) NOT NULL, topic VARCHAR(255) NOT NULL, difficulty VARCHAR(16) NOT NULL, question_count BIGINT UNSIGNED NOT NULL, missing_count BIGINT UNSIGNED NOT NULL, last_at VARCHAR(32) NOT NULL, PRIMARY KEY(university_id,subject,topic,difficulty));
CREATE TABLE IF NOT EXISTS boardly_mcq.write_lock (id TINYINT PRIMARY KEY, serial BIGINT UNSIGNED NOT NULL DEFAULT 0);
INSERT INTO boardly_mcq.write_lock(id,serial) VALUES(1,0) ON DUPLICATE KEY UPDATE id=id;
CREATE TABLE IF NOT EXISTS boardly_mcq.stage_probe (id VARCHAR(64) PRIMARY KEY);
-- Owner only: grant read role SELECT on control/questions/topic_rollup;
-- writer additionally SELECT/INSERT/UPDATE/DELETE on questions/topic_rollup,
-- SELECT/UPDATE on write_lock and SELECT/INSERT/DELETE on stage_probe.
-- Never grant writes to control and never give runtime DDL, global rights, or root.
-- While staging, withhold questions/topic_rollup/write_lock mutations from runtime.

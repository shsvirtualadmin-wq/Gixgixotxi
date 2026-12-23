-- Stage independently of 0026: adding an index to a 43k-row bank can use ~43k writes.
-- Exact filters align with chapter inventory and avoid a temporary sort on each study page.
CREATE INDEX IF NOT EXISTS idx_mcqs_uni_subject_topic_created_exact
ON mcqs(university_id, subject, topic, created_at DESC, id ASC);

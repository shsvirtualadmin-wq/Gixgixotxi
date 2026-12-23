-- Apply only after checking live sqlite_schema and available daily write budget.
-- This is already declared in 0015; some production deployments may not have applied it.
CREATE INDEX IF NOT EXISTS idx_mcqs_uni_created
ON mcqs(university_id, created_at DESC, id ASC);

CREATE TABLE IF NOT EXISTS arena_attempt_sessions (
  test_id TEXT NOT NULL,
  user_uid TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  deadline_at INTEGER NOT NULL,
  PRIMARY KEY (test_id, user_uid)
);
CREATE INDEX IF NOT EXISTS idx_arena_attempt_sessions_user ON arena_attempt_sessions(user_uid);

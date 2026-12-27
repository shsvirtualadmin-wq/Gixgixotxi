-- Additive, idempotent uniqueness ledgers for test starts and practice completions.
-- No existing rows or counters are migrated, updated or deleted.
CREATE TABLE IF NOT EXISTS daily_test_starts (
  uid TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  pkt_date TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  PRIMARY KEY (uid, attempt_id)
);

CREATE TABLE IF NOT EXISTS daily_practice_completions (
  uid TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  pkt_date TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (uid, attempt_id)
);

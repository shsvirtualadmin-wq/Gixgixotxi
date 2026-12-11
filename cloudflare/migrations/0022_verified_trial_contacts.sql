-- The trial table is created lazily in existing deployments. Ensure it exists for clean environments.
CREATE TABLE IF NOT EXISTS boardly_plan_trials (
  uid TEXT PRIMARY KEY,
  tier TEXT NOT NULL CHECK (tier IN ('plus', 'pro', 'max')),
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > started_at),
  email_address_hash TEXT,
  email_reminders INTEGER NOT NULL DEFAULT 0 CHECK (email_reminders IN (0,1)),
  transferred_to_uid TEXT
);
ALTER TABLE boardly_plan_trials ADD COLUMN trial_verified_email_key TEXT;
ALTER TABLE boardly_plan_trials ADD COLUMN trial_verified_phone_key TEXT;
CREATE UNIQUE INDEX boardly_trial_verified_email ON boardly_plan_trials(trial_verified_email_key);
CREATE UNIQUE INDEX boardly_trial_verified_phone ON boardly_plan_trials(trial_verified_phone_key);

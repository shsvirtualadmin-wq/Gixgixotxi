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

-- Unverified observations are never used as evidence to change account access.
ALTER TABLE boardly_plan_trials ADD COLUMN trial_observed_email_key TEXT;
ALTER TABLE boardly_plan_trials ADD COLUMN trial_observed_phone_key TEXT;
CREATE INDEX boardly_trial_observed_email ON boardly_plan_trials(trial_observed_email_key);
CREATE INDEX boardly_trial_observed_phone ON boardly_plan_trials(trial_observed_phone_key);
CREATE TABLE boardly_trial_contact_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prior_uid TEXT NOT NULL,
  attempt_uid TEXT NOT NULL,
  matched_email INTEGER NOT NULL CHECK (matched_email IN (0,1)),
  matched_phone INTEGER NOT NULL CHECK (matched_phone IN (0,1)),
  first_seen_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewed','dismissed')),
  reviewer_uid TEXT,
  resolved_at INTEGER,
  UNIQUE (prior_uid, attempt_uid),
  CHECK (prior_uid <> attempt_uid),
  CHECK (matched_email = 1 OR matched_phone = 1)
);
CREATE INDEX boardly_trial_contact_reviews_status ON boardly_trial_contact_reviews(status, id DESC);
CREATE INDEX boardly_trial_contact_reviews_attempt ON boardly_trial_contact_reviews(attempt_uid);

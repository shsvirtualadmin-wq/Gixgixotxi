-- Migration 0021: Canonicalize user_plus_badge with plus_badge_id & migrate legacy "plus:<N>" rows from user_pro_badge
-- Non-destructive: preserves every user's previously chosen Plus badge ID (1..50).

CREATE TABLE IF NOT EXISTS user_plus_badge (
  user_id TEXT PRIMARY KEY,
  plus_badge_design INTEGER CHECK (plus_badge_design IS NULL OR (plus_badge_design >= 1 AND plus_badge_design <= 50)),
  plus_badge_visible INTEGER NOT NULL DEFAULT 1 CHECK (plus_badge_visible IN (0, 1)),
  updated_at INTEGER NOT NULL
);

-- Migrate any legacy "plus:<N>" rows stored in user_pro_badge into user_plus_badge without overwriting newer choices
INSERT OR IGNORE INTO user_plus_badge (user_id, plus_badge_design, plus_badge_visible, updated_at)
SELECT
  user_id,
  CAST(SUBSTR(design, 6) AS INTEGER) AS plus_badge_design,
  COALESCE(visible, 1) AS plus_badge_visible,
  COALESCE(updated_at, CAST(strftime('%s', 'now') AS INTEGER) * 1000) AS updated_at
FROM user_pro_badge
WHERE LOWER(design) LIKE 'plus:%'
  AND CAST(SUBSTR(design, 6) AS INTEGER) BETWEEN 1 AND 50;

-- Normalize invalid/out-of-range plus_badge_design values back to canonical default (#01 Comet Orbit)
UPDATE user_plus_badge
SET plus_badge_design = 1
WHERE plus_badge_design IS NOT NULL
  AND (plus_badge_design < 1 OR plus_badge_design > 50);

CREATE INDEX IF NOT EXISTS idx_user_plus_badge_updated ON user_plus_badge(updated_at DESC);

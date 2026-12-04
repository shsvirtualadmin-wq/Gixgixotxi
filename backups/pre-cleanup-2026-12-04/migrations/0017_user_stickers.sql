-- User Stickers & GIFs (shared across DM and Crew chat)
-- Owner-only read/write enforced by server API (/api/stickers) and Firestore/Storage rules.
-- PLUS required server-side for source IN ('uploaded', 'made', 'drawn').
-- Free users may save/favorite/use 'library' and 'saved' items.

CREATE TABLE IF NOT EXISTS user_stickers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('gif', 'sticker')),
  source TEXT NOT NULL CHECK (source IN ('library', 'saved', 'uploaded', 'made', 'drawn')),
  url TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '',
  r2_key TEXT NOT NULL DEFAULT '',
  is_favorite INTEGER NOT NULL DEFAULT 0,
  last_used_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_stickers_user_created
  ON user_stickers(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_stickers_user_recent
  ON user_stickers(user_id, last_used_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_stickers_user_fav
  ON user_stickers(user_id, is_favorite, created_at DESC);

CREATE TABLE IF NOT EXISTS user_sticker_reports (
  id TEXT PRIMARY KEY,
  reporter_uid TEXT NOT NULL,
  item_id TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('gif', 'sticker')),
  reason TEXT NOT NULL DEFAULT 'inappropriate',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_sticker_reports_item
  ON user_sticker_reports(item_id, created_at DESC);

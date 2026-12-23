-- Additive expression/partial indexes preserving legacy NULL handling in Commons.
CREATE INDEX IF NOT EXISTS idx_posts_visible_pinned_created_expr
ON posts(COALESCE(is_pinned, 0) DESC, created_at DESC)
WHERE COALESCE(is_hidden, 0) = 0;
CREATE INDEX IF NOT EXISTS idx_posts_public_story_created_expr
ON posts(created_at DESC, id DESC)
WHERE COALESCE(is_hidden, 0) = 0
  AND visibility = 'public' AND status = 'published'
  AND (COALESCE(type, '') = 'story' OR instr(COALESCE(tags_json, ''), '"commons-story"') > 0);

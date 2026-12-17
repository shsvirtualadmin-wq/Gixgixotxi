// SQL guard shared by concurrent requests across Worker isolates.
// The first insert and second counter update must be executed in one D1 batch.
export const POST_QUOTA_PREDICATE = `(SELECT COUNT(*) FROM posts
  WHERE (real_author_uid = ? OR author_uid = ?) AND created_at >= ? AND created_at < ?) < ?
  AND COALESCE((SELECT count FROM rate_limits WHERE rate_key = ?),0) < ?`;
export const POST_QUOTA_COUNTER_SQL = `INSERT INTO rate_limits(rate_key,count,window_start)
  SELECT ?, (SELECT COUNT(*) FROM posts WHERE (real_author_uid=? OR author_uid=?) AND created_at>=? AND created_at<?), ?
  WHERE changes() = 1
  ON CONFLICT(rate_key) DO UPDATE SET count=MAX(rate_limits.count+1,excluded.count),window_start=excluded.window_start`;
export function postQuotaBinds(uid, window, limit) {
  const key = `post_daily:${uid}:${window.dateKey}`;
  return { predicate:[uid,uid,window.windowStartMs,window.resetAtMs,limit,key,limit],
    counter:[key,uid,uid,window.windowStartMs,window.resetAtMs,window.windowStartMs] };
}

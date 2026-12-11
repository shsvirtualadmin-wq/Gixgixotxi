import type { RewardsD1Database } from './firestoreRestAdmin';
import { getDueTrialNotices, TRIAL_DAY_MS, TRIAL_NOTICE_PREFIX, type TrialNoticeSource } from './trialNoticeModel';

export async function materializeTrialInboxNotices(db: RewardsD1Database, uid: string, now = Date.now()) {
  const trial = await db.prepare(`SELECT uid, tier, started_at, expires_at FROM boardly_plan_trials
    WHERE uid = ?1 AND transferred_to_uid IS NULL LIMIT 1`).bind(uid).first<TrialNoticeSource>();
  if (!trial) return;
  const notices = getDueTrialNotices(trial, now);
  if (!notices.length) return;
  const latest = notices.at(-1)!;
  if (await db.prepare('SELECT 1 FROM notifications WHERE id = ?1 AND user_id = ?2').bind(latest.id, uid).first()) return;
  // The insert is conditional on the same ownership and end time still being
  // current, so a simultaneous guest conversion cannot create a stale notice.
  await db.batch(notices.map((notice) => db.prepare(`INSERT OR IGNORE INTO notifications
    (id, user_id, type, title, message, link, read, is_pinned, created_at)
    SELECT ?1, uid, 'system', ?2, ?3, '/dashboard/plan', 0, 0, ?4
    FROM boardly_plan_trials WHERE uid = ?5 AND started_at = ?6 AND expires_at = ?7
      AND transferred_to_uid IS NULL`).bind(notice.id, notice.title, notice.message,
      notice.dueAt, uid, trial.started_at, trial.expires_at)));
}

/** Materializes a bounded batch independently of email eligibility/sender availability. */
export async function materializeDueTrialInboxNotices(db: RewardsD1Database, now = Date.now()) {
  const ready = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'boardly_plan_trials'").first();
  if (!ready) return { inboxConsidered: 0 };
  const due = await db.prepare(`SELECT t.uid FROM boardly_plan_trials t
    WHERE t.transferred_to_uid IS NULL AND t.started_at <= ?1 - ?2
      AND t.expires_at >= ?1 - 7 * ?2
      AND NOT EXISTS (
        SELECT 1 FROM notifications n WHERE n.user_id = t.uid AND n.id =
          ?3 || t.uid || ':' || t.started_at || ':' ||
          CASE WHEN t.expires_at <= ?1 THEN 'expired'
            ELSE 'day-' || CAST((?1-t.started_at)/?2 AS INTEGER) END
      )
    ORDER BY (t.expires_at <= ?1) DESC, t.expires_at, t.uid LIMIT 12`)
    .bind(now, TRIAL_DAY_MS, TRIAL_NOTICE_PREFIX).all<{ uid: string }>();
  for (const row of due.results) await materializeTrialInboxNotices(db, row.uid, now);
  return { inboxConsidered: due.results.length };
}

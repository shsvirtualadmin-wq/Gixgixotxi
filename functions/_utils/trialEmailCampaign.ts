import {
  lookupFirebaseAuthAccountViaIdentityToolkit, parseServiceAccountFromEnv,
  type FirebaseAuthAccountLookupResult, type RewardsD1Database, type RewardsEnv,
} from './firestoreRestAdmin';
import { sendVerifiedProductEmail, type ProductEmailEnv } from './verifiedProductEmail';
import { createTrialEmailOptOutToken } from './trialEmailOptOut';
import { latestTrialEmail, TRIAL_DAY_MS, TRIAL_EMAIL_RETRY_WINDOW_MS, TRIAL_NOTICE_PREFIX, type TrialNoticeSource } from './trialNoticeModel';
import { boardlyOrigin, practiceDay, practiceEmailHash } from './practiceEmailCampaign';

export type TrialEmailEnv = RewardsEnv & ProductEmailEnv & {
  BOARDLY_TRIAL_EMAILS?: string;
  BOARDLY_TRIAL_EMAIL_DAILY_CAP?: string;
  PRACTICE_SCHEDULER_SECRET?: string;
};
const leaseMs = 10 * 60_000;

export function trialEmailCap(env: TrialEmailEnv) {
  const n = Number(env.BOARDLY_TRIAL_EMAIL_DAILY_CAP);
  return Number.isSafeInteger(n) && n > 0 && n <= 60 ? n : 0;
}
export function trialEmailEnabled(env: TrialEmailEnv) {
  return env.BOARDLY_TRIAL_EMAILS === '1' && !!env.DB && !!env.RESEND_API_KEY?.trim() &&
    /^[a-f0-9]{64}$/.test(env.PRACTICE_SCHEDULER_SECRET?.trim() || '') && trialEmailCap(env) > 0;
}

async function ensureOutbox(db: RewardsD1Database) {
  const result = await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS boardly_trial_email_outbox (
      id TEXT PRIMARY KEY, due_at INTEGER NOT NULL, attempts INTEGER NOT NULL,
      lease_until INTEGER NOT NULL, lease_id TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('pending','queued','skipped')))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS boardly_trial_email_budget (
      day TEXT PRIMARY KEY, claimed INTEGER NOT NULL)`),
  ]);
  if (result.some((row) => !row.success)) throw new Error('Trial email storage unavailable');
}

export async function dispatchTrialEmails(env: TrialEmailEnv, now = Date.now(), deps?: {
  lookup?: (uid: string) => Promise<FirebaseAuthAccountLookupResult>;
  send?: typeof sendVerifiedProductEmail;
}) {
  const cap = trialEmailCap(env);
  const summary = { considered: 0, queued: 0, skipped: 0, failed: 0 };
  if (!trialEmailEnabled(env)) return summary;
  const sa = parseServiceAccountFromEnv(env);
  if (!sa && !deps?.lookup) return summary;
  const db = env.DB!;
  // A rollout can leave the Pages endpoint deployed before the first trial.
  const ready = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'boardly_plan_trials'").first();
  if (!ready) return summary;
  await ensureOutbox(db);
  const candidates = await db.prepare(`WITH due AS (
      SELECT uid, tier, started_at, expires_at, email_address_hash,
        CASE WHEN expires_at <= ?1 THEN expires_at
          ELSE started_at + CAST((?1-started_at)/?2 AS INTEGER)*?2 END AS due_at,
        ?3 || uid || ':' || started_at || ':' ||
          CASE WHEN expires_at <= ?1 THEN 'expired'
            ELSE 'day-' || CAST((?1-started_at)/?2 AS INTEGER) END AS notice_id
      FROM boardly_plan_trials
      WHERE email_reminders = 1 AND email_address_hash IS NOT NULL AND transferred_to_uid IS NULL AND uid NOT GLOB 'guest_*'
        AND started_at <= (?1 - ?2) AND expires_at > (?1 - ?4)
    )
    SELECT d.uid, d.tier, d.started_at, d.expires_at, d.email_address_hash
    FROM due d LEFT JOIN boardly_trial_email_outbox o ON o.id = d.notice_id
    WHERE d.due_at > (?1 - ?4)
      AND (o.id IS NULL OR (o.state='pending' AND o.lease_until <= ?1 AND o.attempts < 3))
    ORDER BY (d.expires_at <= ?1) DESC, d.due_at, d.uid LIMIT ?5`)
    .bind(now, TRIAL_DAY_MS, TRIAL_NOTICE_PREFIX, TRIAL_EMAIL_RETRY_WINDOW_MS, 8)
    .all<TrialNoticeSource & { email_address_hash: string }>();
  const today = practiceDay(now);

  for (const row of candidates.results) {
    const notice = latestTrialEmail(row, now);
    if (!notice) continue;
    const leaseId = crypto.randomUUID();
    const claim = await db.prepare(`INSERT INTO boardly_trial_email_outbox
      (id, due_at, attempts, lease_until, lease_id, state) VALUES (?1, ?2, 1, ?3, ?4, 'pending')
      ON CONFLICT(id) DO UPDATE SET attempts=attempts+1, lease_until=excluded.lease_until, lease_id=excluded.lease_id
      WHERE state='pending' AND lease_until <= ?5 AND attempts < 3`)
      .bind(notice.id, notice.dueAt, now + leaseMs, leaseId, now).run();
    if (!claim.success || claim.meta?.changes !== 1) continue;

    const finish = async (state: 'skipped' | 'queued') => {
      await db.prepare(`UPDATE boardly_trial_email_outbox SET state=?1
        WHERE id=?2 AND lease_id=?3`).bind(state, notice.id, leaseId).run();
    };
    const auth = await (deps?.lookup?.(row.uid) || lookupFirebaseAuthAccountViaIdentityToolkit({ sa: sa!, uid: row.uid }))
      .catch(() => null);
    if (!auth?.ok) { summary.failed++; continue; }
    if (!auth.user || auth.user.uid !== row.uid || !auth.user.emailVerified || auth.user.disabled ||
        await practiceEmailHash(auth.user.email) !== row.email_address_hash) {
      await finish('skipped'); summary.skipped++; continue;
    }

    // Re-check live opt-in/current trial ownership before claiming a send slot.
    const current = await db.prepare(`SELECT 1 FROM boardly_plan_trials WHERE uid=?1 AND started_at=?2
      AND expires_at=?3 AND email_reminders=1 AND email_address_hash=?4 AND transferred_to_uid IS NULL`)
      .bind(row.uid, row.started_at, row.expires_at, row.email_address_hash).first();
    if (!current) { await finish('skipped'); summary.skipped++; continue; }

    const slot = await db.prepare(`INSERT INTO boardly_trial_email_budget(day,claimed) VALUES (?1,1)
      ON CONFLICT(day) DO UPDATE SET claimed=claimed+1 WHERE claimed < ?2`).bind(today, cap).run();
    if (!slot.success || slot.meta?.changes !== 1) {
      // Budget rejection is not a delivery attempt.
      await db.prepare("UPDATE boardly_trial_email_outbox SET attempts=attempts-1, lease_until=0 WHERE id=?1 AND lease_id=?2")
        .bind(notice.id, leaseId).run();
      break;
    }

    summary.considered++;
    const token = await createTrialEmailOptOutToken(row.uid, row.started_at, env.PRACTICE_SCHEDULER_SECRET!.trim());
    const link = `${boardlyOrigin}/api/trial-email-preferences?token=${token}`;
    const result = await (deps?.send || sendVerifiedProductEmail)(env, {
      to: auth.user.email,
      subject: notice.subject,
      text: `${notice.message}\n\nView plans: ${boardlyOrigin}/dashboard/plan\n\nStop trial emails: ${link}`,
      key: 'boardly-trial-' + await practiceEmailHash(notice.id),
      headers: { 'List-Unsubscribe': `<${link}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    }).catch(() => 'failed' as const);
    if (result === 'queued') { await finish('queued'); summary.queued++; }
    else if (result === 'skipped') { await finish('skipped'); summary.skipped++; }
    else summary.failed++;
  }

  // Retry horizon is less than Resend's idempotency window. Retain the ledger
  // beyond that horizon for operational diagnosis, without any raw addresses.
  await db.batch([
    db.prepare('DELETE FROM boardly_trial_email_outbox WHERE due_at <?1').bind(now - 30 * TRIAL_DAY_MS),
    db.prepare('DELETE FROM boardly_trial_email_budget WHERE day <?1').bind(practiceDay(now - 30 * TRIAL_DAY_MS)),
  ]);
  return summary;
}

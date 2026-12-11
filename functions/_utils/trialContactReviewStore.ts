import type { RewardsD1Database } from './firestoreRestAdmin';
import type { TrialContactKeys } from './trialContactKeys';

export async function hasTrialContactReview(db: RewardsD1Database, uid: string): Promise<boolean> {
  return Boolean(await db.prepare('SELECT id FROM boardly_trial_contact_reviews WHERE attempt_uid = ?1 LIMIT 1').bind(uid).first());
}

export async function recordTrialContactReview(db: RewardsD1Database, uid: string, keys: TrialContactKeys, now: number): Promise<boolean> {
  const result = await db.prepare(`INSERT INTO boardly_trial_contact_reviews
    (prior_uid,attempt_uid,matched_email,matched_phone,first_seen_at)
    SELECT uid,?1,
      CASE WHEN trial_observed_email_key = ?2 OR trial_verified_email_key = ?2 THEN 1 ELSE 0 END,
      CASE WHEN trial_observed_phone_key = ?3 OR trial_verified_phone_key = ?3 THEN 1 ELSE 0 END,?4
    FROM boardly_plan_trials
    WHERE uid <> ?1 AND (trial_observed_email_key = ?2 OR trial_observed_phone_key = ?3
      OR trial_verified_email_key = ?2 OR trial_verified_phone_key = ?3)
      AND NOT EXISTS (SELECT 1 FROM boardly_trial_contact_reviews r
        WHERE r.prior_uid = boardly_plan_trials.uid AND r.attempt_uid = ?1)
    ORDER BY started_at,uid LIMIT MAX(0, 8 - (
      SELECT COUNT(*) FROM boardly_trial_contact_reviews WHERE attempt_uid = ?1
    ))
    ON CONFLICT(prior_uid,attempt_uid) DO NOTHING`).bind(uid,keys.email,keys.phone,now).run();
  if (!result.success) throw new Error('Trial review queue unavailable');
  return (result.meta?.changes ?? 0) > 0 || await hasTrialContactReview(db,uid);
}

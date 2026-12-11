import { planRank, type PlanTier } from '../../src/lib/planTier';
import type { RewardsD1Database, RewardsD1PreparedStatement } from './firestoreRestAdmin';

import type { TrialContactKeys } from './trialContactKeys';

export const BOARDLY_TRIAL_DAYS = { pro: 14, plus: 14, max: 7 } as const;
export type TrialTier = keyof typeof BOARDLY_TRIAL_DAYS;
export interface TrialRow { uid: string; tier: TrialTier; started_at: number; expires_at: number; transferred_to_uid: string | null }
export const isTrialTier = (value: unknown): value is TrialTier =>
  typeof value === 'string' && Object.hasOwn(BOARDLY_TRIAL_DAYS, value);

const schema = `CREATE TABLE IF NOT EXISTS boardly_plan_trials (
  uid TEXT PRIMARY KEY,
  tier TEXT NOT NULL CHECK (tier IN ('plus', 'pro', 'max')),
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > started_at),
  email_address_hash TEXT,
  email_reminders INTEGER NOT NULL DEFAULT 0 CHECK (email_reminders IN (0,1)),
  transferred_to_uid TEXT
)`;
const schemaByDb = new WeakMap<RewardsD1Database, Promise<void>>();

export function ensureBoardlyPlanTrialSchema(db: RewardsD1Database): Promise<void> {
  let initialized = schemaByDb.get(db);
  if (!initialized) {
    initialized = Promise.resolve().then(async () => {
      const result = await db.prepare(schema).run();
      if (!result.success) throw new Error('Trial table unavailable');
    }).catch(error => { schemaByDb.delete(db); throw error; });
    schemaByDb.set(db, initialized);
  }
  return initialized;
}

export async function readBoardlyPlanTrial(db: RewardsD1Database, uid: string): Promise<TrialRow | null> {
  await ensureBoardlyPlanTrialSchema(db);
  return db.prepare('SELECT uid, tier, started_at, expires_at, transferred_to_uid FROM boardly_plan_trials WHERE uid = ?1')
    .bind(uid).first<TrialRow>();
}

export function isActiveBoardlyTrial(row: TrialRow | null, now: number): row is TrialRow {
  return Boolean(row && isTrialTier(row.tier) && !row.transferred_to_uid && row.started_at <= now && now < row.expires_at);
}

export async function withBoardlyTrialTier(db: RewardsD1Database | undefined, uid: string, base: PlanTier, now = Date.now()): Promise<PlanTier> {
  if (!db || !uid || base === 'max') return base;
  // Entitlement reads never elevate users if D1 is unavailable, and never hide an existing paid plan.
  const row = await readBoardlyPlanTrial(db, uid).catch(() => null);
  return isActiveBoardlyTrial(row, now) && planRank(row.tier) > planRank(base) ? row.tier : base;
}

export async function beginBoardlyPlanTrial(db: RewardsD1Database, uid: string, tier: TrialTier, now: number, isGuest: boolean, emailAddressHash: string | null, contactKeys?: TrialContactKeys, observation?: TrialContactKeys) {
  await ensureBoardlyPlanTrialSchema(db);
  const expires = now + BOARDLY_TRIAL_DAYS[tier] * 86_400_000;
  if (observation) {
    if (contactKeys && isGuest) throw new Error('Verified contacts require a registered account');
    // Atomic: a concurrent unverified match cannot create two trials. Verified
    // ownership can supersede an observation, but never another verified claim.
    return db.prepare(`INSERT INTO boardly_plan_trials
      (uid,tier,started_at,expires_at,email_reminders,email_address_hash,
       trial_verified_email_key,trial_verified_phone_key,trial_observed_email_key,trial_observed_phone_key)
      SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10
      WHERE (?11 = 0 OR EXISTS (
        SELECT 1 FROM guest_accounts WHERE uid = ?1 AND is_guest = 1 AND upgraded_to_uid IS NULL
          AND COALESCE(is_suspended, 0) = 0 AND COALESCE(abandoned_at, 0) = 0 AND COALESCE(status, 'active') = 'active'
      )) AND (?7 IS NOT NULL OR NOT EXISTS (
        SELECT 1 FROM boardly_plan_trials
        WHERE trial_observed_email_key = ?9 OR trial_observed_phone_key = ?10
          OR trial_verified_email_key = ?9 OR trial_verified_phone_key = ?10
      )) ON CONFLICT DO NOTHING`)
      .bind(uid,tier,now,expires,emailAddressHash ? 1 : 0,emailAddressHash,
        contactKeys?.email ?? null,contactKeys?.phone ?? null,observation.email,observation.phone,isGuest ? 1 : 0).run();
  }
  if (contactKeys) {
    if (isGuest) throw new Error('Verified contacts require a registered account');
    return db.prepare(`INSERT INTO boardly_plan_trials
      (uid, tier, started_at, expires_at, email_reminders, email_address_hash, trial_verified_email_key, trial_verified_phone_key)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT DO NOTHING`)
      .bind(uid, tier, now, expires, emailAddressHash ? 1 : 0, emailAddressHash, contactKeys.email, contactKeys.phone).run();
  }
  // Atomic no-renewal guard; guest lifecycle exclusion also prevents an activation after conversion/migration.
  return db.prepare(`INSERT INTO boardly_plan_trials (uid, tier, started_at, expires_at, email_reminders, email_address_hash)
    SELECT ?1, ?2, ?3, ?4, ?6, ?7 WHERE ?5 = 0 OR EXISTS (
      SELECT 1 FROM guest_accounts WHERE uid = ?1 AND is_guest = 1 AND upgraded_to_uid IS NULL
      AND COALESCE(is_suspended, 0) = 0 AND COALESCE(abandoned_at, 0) = 0 AND COALESCE(status, 'active') = 'active'
    ) ON CONFLICT(uid) DO NOTHING`).bind(uid, tier, now, expires, isGuest ? 1 : 0, emailAddressHash ? 1 : 0, emailAddressHash).run();
}

export async function transferBoardlyPlanTrial(db: RewardsD1Database, guestUid: string, registeredUid: string, also: RewardsD1PreparedStatement[] = [], transferEntitlement = true) {
  if (!guestUid.startsWith('guest_') || !registeredUid || registeredUid.startsWith('guest_')) return;
  await ensureBoardlyPlanTrialSchema(db);
  // One transaction; retain both consumption records. An existing target trial never gets extended or overwritten.
  await db.batch([
    ...also,
    ...(transferEntitlement ? [db.prepare(`INSERT INTO boardly_plan_trials (uid, tier, started_at, expires_at, email_reminders, email_address_hash)
      SELECT ?2, tier, started_at, expires_at, email_reminders, email_address_hash FROM boardly_plan_trials WHERE uid = ?1 AND transferred_to_uid IS NULL
      ON CONFLICT(uid) DO NOTHING`).bind(guestUid, registeredUid)] : []),
    db.prepare('UPDATE boardly_plan_trials SET transferred_to_uid = ?2 WHERE uid = ?1 AND transferred_to_uid IS NULL')
      .bind(guestUid, registeredUid),
  ]);
}

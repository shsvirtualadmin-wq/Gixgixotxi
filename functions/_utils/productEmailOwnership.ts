import type { RewardsD1Database } from './firestoreRestAdmin';

type VerificationEnv = {
  DB?: RewardsD1Database;
  OTP_HMAC_SECRET?: string;
  EMAIL_VERIFICATION_SECRET?: string;
  INTERNAL_EMAIL_SECRET?: string;
};

const DEFAULT_OTP_HMAC_SECRET = 'boardly-default-otp-hmac-secret-v1-do-not-expose';

async function ensureProofTable(db: RewardsD1Database) {
  const result = await db.prepare(`CREATE TABLE IF NOT EXISTS product_email_ownership (
    user_id TEXT PRIMARY KEY, email_hash TEXT NOT NULL, verified_at INTEGER NOT NULL
  )`).run();
  if (!result.success) throw new Error('Email ownership storage unavailable');
}

// Call only after a real email OTP or emailed verification link has been validated.
export async function recordProductEmailOwnership(db: RewardsD1Database, uid: string, emailHash: string, now: number) {
  if (!uid || !/^[a-f0-9]{64}$/.test(emailHash)) return;
  await ensureProofTable(db);
  const result = await db.prepare(`INSERT INTO product_email_ownership (user_id, email_hash, verified_at)
    VALUES (?1, ?2, ?3) ON CONFLICT(user_id) DO UPDATE SET
    email_hash=excluded.email_hash, verified_at=excluded.verified_at
    WHERE excluded.verified_at >= product_email_ownership.verified_at`).bind(uid, emailHash, now).run();
  if (!result.success) throw new Error('Email ownership storage unavailable');
}

export async function hasProductEmailOwnership(env: VerificationEnv, uid: string, email: string): Promise<boolean> {
  const secret = (env.OTP_HMAC_SECRET || env.EMAIL_VERIFICATION_SECRET || env.INTERNAL_EMAIL_SECRET || DEFAULT_OTP_HMAC_SECRET).trim();
  if (!env.DB || !uid || !email) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode('email:' + email.trim().toLowerCase()));
  const hash = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('');
  await ensureProofTable(env.DB);
  const row = await env.DB.prepare('SELECT user_id FROM product_email_ownership WHERE user_id = ?1 AND email_hash = ?2 AND verified_at > 0 LIMIT 1')
    .bind(uid, hash).first<{user_id:string}>();
  return row?.user_id === uid;
}

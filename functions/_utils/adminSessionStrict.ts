import { extractSessionIdFromRequest, lookupFirebaseAuthAccountViaIdentityToolkit, type ServiceAccountCredentials, type RewardsD1Database, type VerifiedFirebaseToken } from './firestoreRestAdmin';
import { extractTrustedDeviceTokensFromRequest, hashTrustedDeviceToken } from './twoFactorCrypto';

export type AdminSessionState = {
  status: 'verified' | 'revoked' | 'email_required' | 'factor_required';
  totp: boolean;
  email: boolean;
};
type SessionRow = { email_verified: number; verified_auth_time: number };
type FactorRow = { totp_enabled: number; email_2fa_enabled: number };
type DeviceRow = { user_id: string; revoked: number; expires_at: number };

// Deliberately read-only: a privileged API must not heal a missing auth record,
// turn off 2FA during recovery, or swallow a D1 failure.
export async function readStrictAdminSession(
  db: RewardsD1Database, token: VerifiedFirebaseToken, request: Request, secret?: string, now = Date.now(),
): Promise<AdminSessionState> {
  const authTime = Number(token.authTime);
  const stopped: AdminSessionState = { status: 'revoked', totp: false, email: false };
  if (!Number.isSafeInteger(authTime) || authTime <= 0 || authTime > Math.floor(now / 1000) + 30) return stopped;
  const sessionId = extractSessionIdFromRequest(request);
  const [row, factors, browserSession] = await Promise.all([
    db.prepare('SELECT email_verified, verified_auth_time FROM email_verification_sessions WHERE user_id = ?1 LIMIT 1')
      .bind(token.uid).first<SessionRow>(),
    db.prepare('SELECT totp_enabled, email_2fa_enabled FROM user_2fa WHERE user_id = ?1 LIMIT 1')
      .bind(token.uid).first<FactorRow>(),
    sessionId ? db.prepare('SELECT user_id, revoked_at FROM sessions WHERE id = ?1 LIMIT 1')
      .bind(sessionId).first<{ user_id: string; revoked_at: number | null }>() : null,
  ]);
  const verifiedAt = Number(row?.verified_auth_time ?? 0);
  if ((browserSession?.user_id === token.uid && Number(browserSession.revoked_at) > 0) ||
      (verifiedAt < 0 && authTime <= -verifiedAt)) return stopped;

  const totp = Number(factors?.totp_enabled) === 1;
  const email = Number(factors?.email_2fa_enabled) === 1;
  const state = (status: AdminSessionState['status']): AdminSessionState => ({ status, totp, email });
  const emailVerified = Number(row?.email_verified) === 1 ||
    (token.emailVerified === true && Number(row?.email_verified) !== 0);
  if (!emailVerified) return state('email_required');
  if (!totp && !email) return state('verified');

  // A stale localStorage value must not mask a valid HttpOnly cookie. Never
  // recognize a trusted-device credential derived using the public legacy default.
  if (secret?.trim()) {
    for (const candidate of extractTrustedDeviceTokensFromRequest(request)) {
      const hash = await hashTrustedDeviceToken(candidate, secret);
      const device = await db.prepare(
        'SELECT user_id, revoked, expires_at FROM trusted_devices WHERE token_hash = ?1 AND revoked = 0 LIMIT 1',
      ).bind(hash).first<DeviceRow>();
      if (device?.user_id === token.uid && Number(device.revoked) === 0 && Number(device.expires_at) > now) {
        return state('verified');
      }
    }
  }

  // Rows for other logins (even a later abandoned attempt) cannot block this
  // login. An expired challenge still requires a new proof if none was recorded.
  const pending = await db.prepare(
    'SELECT verified FROM pending_2fa_challenges WHERE user_id = ?1 AND auth_time = ?2 ORDER BY created_at DESC LIMIT 1',
  ).bind(token.uid, authTime).first<{ verified: number }>();
  return state(row && Number(row.email_verified) === 1 && verifiedAt >= authTime &&
    (!pending || Number(pending.verified) === 1) ? 'verified' : 'factor_required');
}

export async function verifySessionStrict(db: RewardsD1Database, token: VerifiedFirebaseToken, request: Request, secret?: string) {
  return (await readStrictAdminSession(db, token, request, secret)).status === 'verified';
}


export async function checkFirebaseAdminAccount(
  account: ServiceAccountCredentials, token: VerifiedFirebaseToken,
  lookup = lookupFirebaseAuthAccountViaIdentityToolkit,
): Promise<'active' | 'revoked' | 'unavailable'> {
  const result = await lookup({ sa: account, uid: token.uid });
  if (!result.ok) return 'unavailable';
  if (!result.user || result.user.uid !== token.uid || result.user.disabled) return 'revoked';
  const validSince = result.user.validSinceSec ?? 0;
  if (!Number.isSafeInteger(validSince) || validSince < 0) return 'unavailable';
  return Number(token.authTime) >= validSince ? 'active' : 'revoked';
}

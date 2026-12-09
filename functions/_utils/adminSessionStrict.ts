import {
  isD1UserSessionVerified,
  type RewardsD1Database,
  type RewardsD1PreparedStatement,
  type VerifiedFirebaseToken,
} from './firestoreRestAdmin';

export async function verifySessionStrict(db: RewardsD1Database, token: VerifiedFirebaseToken, request: Request, secret?: string) {
  // The shared helper tolerates missing auth tables for legacy/local callers; a
  // privileged route must not treat a failed auth-storage lookup as 2FA turned off.
  let unavailable = false;
  const observation = (statement: RewardsD1PreparedStatement): RewardsD1PreparedStatement => ({
    bind: (...args: Parameters<RewardsD1PreparedStatement['bind']>) => observation(statement.bind(...args)),
    first: async <T>(colName?: string) => {
      try { return await statement.first<T>(colName); }
      catch (error) { unavailable = true; throw error; }
    },
    all: async <T>() => {
      try { return await statement.all<T>(); }
      catch (error) { unavailable = true; throw error; }
    },
    run: async () => {
      try {
        const result = await statement.run();
        if (!result.success) unavailable = true;
        return result;
      } catch (error) { unavailable = true; throw error; }
    },
  });
  const strictDb: RewardsD1Database = {
    prepare(query) {
      try { return observation(db.prepare(query)); }
      catch (error) { unavailable = true; throw error; }
    },
    batch: (statements) => db.batch(statements),
  };
  // Do not let initial email-session healing stand in for 2FA on a fresh login.
  // Existing trusted devices still use Boardly's verifier, but only with a
  // configured secret (never its legacy fallback for this privileged route).
  const row = await strictDb.prepare(
    'SELECT user_id, email_hash, email_verified, verified_auth_time, verified_at FROM email_verification_sessions WHERE user_id = ?1 LIMIT 1'
  ).bind(token.uid).first<{ email_verified: number; verified_auth_time: number }>();
  const twoFactor = await strictDb.prepare(
    'SELECT user_id, totp_enabled, email_2fa_enabled, recovery_disable_at FROM user_2fa WHERE user_id = ?1 LIMIT 1'
  ).bind(token.uid).first<{ totp_enabled: number; email_2fa_enabled: number; recovery_disable_at: number | null }>();
  const waitingRecovery = Number(twoFactor?.recovery_disable_at ?? 0);
  const active2fa = Boolean(twoFactor && (Number(twoFactor.email_2fa_enabled) === 1 ||
    Number(twoFactor.totp_enabled) === 1) && (!waitingRecovery || Date.now() < waitingRecovery));
  // Honor explicit revocations even if a legacy trusted-device row exists.
  if (row && Number(row.verified_auth_time) < 0 &&
    Number(token.authTime || token.iat || 0) <= Math.abs(Number(row.verified_auth_time))) {
    return false;
  }
  if (active2fa && (!row || Number(row.email_verified) !== 1)) return false;
  let sessionRequest = request;
  if (!secret?.trim()) {
    const headers = new Headers(request.headers);
    headers.delete('Cookie');
    headers.delete('X-Trusted-Device');
    sessionRequest = new Request(request.url, { headers });
  }
  const authorized = await isD1UserSessionVerified(strictDb, token, { request: sessionRequest, hmacSecret: secret });
  if (unavailable) throw new Error('Session storage unavailable');
  return authorized;
}

import type { RewardsD1Database, RewardsD1PreparedStatement, VerifiedFirebaseToken } from './firestoreRestAdmin';

export const SINGLE_DEVICE_SCHEMA = `CREATE TABLE IF NOT EXISTS account_sign_in_devices (
  user_id TEXT PRIMARY KEY, auth_time INTEGER NOT NULL, session_id TEXT NOT NULL
)`;

export type ActiveSignIn = { auth_time: number; session_id: string };

export function signedAuthTime(token: Pick<VerifiedFirebaseToken, 'authTime'>, now = Date.now()): number | null {
  const t = token.authTime;
  return typeof t === 'number' && Number.isSafeInteger(t) && t > 0 && t <= Math.floor(now / 1000) + 30 ? t : null;
}

const schemaReady = new WeakMap<RewardsD1Database, Promise<void>>();
async function ensureSchema(db: RewardsD1Database) {
  let pending = schemaReady.get(db);
  if (!pending) {
    pending = db.prepare(SINGLE_DEVICE_SCHEMA).run().then(result => {
      if (!result.success) throw new Error('Could not initialize sign-in device policy');
    }).catch(error => {
      schemaReady.delete(db);
      throw error;
    });
    schemaReady.set(db, pending);
  }
  await pending;
}

export async function readActiveSignIn(db: RewardsD1Database, uid: string) {
  const select = () => db.prepare('SELECT auth_time, session_id FROM account_sign_in_devices WHERE user_id = ?1')
    .bind(uid).first<ActiveSignIn>();
  try {
    return await select();
  } catch (error) {
    if (!/no such table:\s*(?:main\.)?account_sign_in_devices\b/i.test(String(error))) throw error;
    await ensureSchema(db);
    return select();
  }
}

// auth_time is the verified time of the initial authentication, not the changing token iat.
// A refresh, restored tab, or slower request from an older device cannot reclaim access.
export function isSupersededSignIn(
  active: ActiveSignIn | null, authTime: number | null, sessionId: string | null,
): boolean {
  return !!active && (authTime === null || authTime < active.auth_time ||
    (authTime === active.auth_time && active.session_id !== sessionId));
}

export async function claimActiveSignIn(
  db: RewardsD1Database, uid: string, authTime: number, sessionId: string, now: number,
  insertBrowserSession?: RewardsD1PreparedStatement,
): Promise<boolean> {
  await ensureSchema(db);
  const results = await db.batch([
    ...(insertBrowserSession ? [insertBrowserSession] : []),
    db.prepare(`INSERT INTO account_sign_in_devices (user_id, auth_time, session_id)
      SELECT ?1, ?2, ?3 WHERE EXISTS
        (SELECT 1 FROM sessions WHERE id = ?3 AND user_id = ?1 AND revoked_at IS NULL)
      ON CONFLICT(user_id) DO UPDATE SET auth_time = excluded.auth_time, session_id = excluded.session_id
      WHERE excluded.auth_time > account_sign_in_devices.auth_time`).bind(uid, authTime, sessionId),
    db.prepare(`UPDATE sessions SET revoked_at = ?1
      WHERE user_id = ?2 AND id <> ?3 AND revoked_at IS NULL
      AND EXISTS (SELECT 1 FROM account_sign_in_devices WHERE user_id = ?2 AND auth_time = ?4 AND session_id = ?3)`)
      .bind(now, uid, sessionId, authTime),
    ...(insertBrowserSession ? [db.prepare(`UPDATE sessions SET revoked_at = ?1
      WHERE user_id = ?2 AND id = ?3 AND revoked_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM account_sign_in_devices WHERE user_id = ?2 AND auth_time = ?4 AND session_id = ?3)`)
      .bind(now, uid, sessionId, authTime)] : []),
    db.prepare('SELECT auth_time, session_id FROM account_sign_in_devices WHERE user_id = ?1').bind(uid),
  ]);
  if (results.some(result => !result.success)) throw new Error('Could not confirm sign-in device');
  const active = results.at(-1)?.results?.[0] as ActiveSignIn | undefined;
  if (!active) throw new Error('Sign-in device record missing');
  return active.auth_time === authTime && active.session_id === sessionId;
}

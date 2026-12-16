import type { RewardsD1Database } from './firestoreRestAdmin';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/constants/permissions.ts';

const DURATIONS = { once: 0, '1h': 3600000, '24h': 86400000, '7d': 604800000 } as const;
type Duration = keyof typeof DURATIONS;
type AccessCaller = { uid: string; email: string; name: string; admin?: boolean; superAdmin: boolean };
const initialized = new WeakMap<RewardsD1Database, Promise<void>>();
async function ensure(db: RewardsD1Database) {
  let init = initialized.get(db);
  if (!init) {
    init = (async () => {
      for (const sql of [
        `CREATE TABLE IF NOT EXISTS boardly_admin_access_requests (
          id TEXT PRIMARY KEY, requester_id TEXT NOT NULL, requester_email TEXT, requester_name TEXT,
          permission TEXT NOT NULL, target_id TEXT, target_label TEXT, reason TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, decided_by TEXT,
          decided_at INTEGER, decision_note TEXT, duration TEXT, grant_id TEXT)`,
        `CREATE TABLE IF NOT EXISTS boardly_admin_access_grants (
          id TEXT PRIMARY KEY, request_id TEXT UNIQUE NOT NULL, user_id TEXT NOT NULL,
          permission TEXT NOT NULL, target_id TEXT, duration TEXT NOT NULL, expires_at INTEGER,
          consumed_at INTEGER, revoked_at INTEGER, created_at INTEGER NOT NULL, granted_by TEXT NOT NULL)`,
        'CREATE INDEX IF NOT EXISTS idx_boardly_access_grants_user ON boardly_admin_access_grants(user_id, permission, target_id)',
        'CREATE INDEX IF NOT EXISTS idx_boardly_access_requests_user ON boardly_admin_access_requests(requester_id, status, created_at)',
      ]) {
        const result = await db.prepare(sql).run();
        if (!result.success) throw new Error('Access storage unavailable.');
      }
    })().catch(error => { initialized.delete(db); throw error; });
    initialized.set(db, init);
  }
  await init;
}

const iso = (value: unknown) => value == null ? null : new Date(Number(value)).toISOString();
const reply = (data: object, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
const deny = (error: string, status = 403) => reply({ ok: false, error }, status);
const mapRequest = (r: Record<string, any>) => ({
  id: r.id, requesterId: r.requester_id, requesterUid: r.requester_id, requesterName: r.requester_name,
  requesterEmail: r.requester_email, permission: r.permission, targetId: r.target_id, targetLabel: r.target_label,
  reason: r.reason, status: r.status, createdAt: iso(r.created_at), decidedBy: r.decided_by,
  decidedAt: iso(r.decided_at), decisionNote: r.decision_note, duration: r.duration, grantId: r.grant_id,
});
const mapGrant = (g: Record<string, any>) => ({
  id: g.id, requestId: g.request_id, userId: g.user_id, adminUid: g.user_id, permission: g.permission,
  targetId: g.target_id, duration: g.duration, expiresAt: iso(g.expires_at), consumedAt: iso(g.consumed_at),
  usedAt: iso(g.consumed_at), revokedAt: iso(g.revoked_at), createdAt: iso(g.created_at), grantedBy: g.granted_by,
});

/** A target-bound grant never authorizes an unscoped directory or another user's data.
 * Consume one-time grants atomically, before returning sensitive data.
 */
export async function authorizeUserDirectory(db: RewardsD1Database, uid: string, targetId: string | null, now = Date.now()): Promise<boolean> {
  await ensure(db);
  const grant = await db.prepare(`SELECT id, duration FROM boardly_admin_access_grants
    WHERE user_id = ?1 AND permission = 'users.view' AND revoked_at IS NULL AND consumed_at IS NULL
      AND (expires_at IS NULL OR expires_at > ?2) AND (target_id IS NULL OR target_id = ?3)
    ORDER BY CASE WHEN duration = 'once' THEN 1 ELSE 0 END, created_at DESC LIMIT 1`)
    .bind(uid, now, targetId).first<{id: string; duration: Duration}>();
  if (!grant) return false;
  if (grant.duration !== 'once') return true;
  const consumed = await db.prepare(`UPDATE boardly_admin_access_grants SET consumed_at = ?2
    WHERE id = ?1 AND consumed_at IS NULL AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?2)`)
    .bind(grant.id, now).run();
  return consumed.success && consumed.meta?.changes === 1;
}

export async function handleAdminAccessStore(request: Request, db: RewardsD1Database, caller: AccessCaller): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!/^\/api\/admin\/access-(requests|grants)(\/|$)/.test(path)) return null;
  if (!caller.admin && !caller.superAdmin) return deny('Admin access required.');
  try {
    await ensure(db);
    const now = Date.now();
    const ownOnly = !caller.superAdmin || path.endsWith('/mine');
    const activeOnly = path.endsWith('/mine');
    if (request.method === 'GET' && ['/api/admin/access-requests', '/api/admin/access-requests/mine', '/api/admin/access-grants'].includes(path)) {
      const requestsQuery = db.prepare(`SELECT * FROM boardly_admin_access_requests WHERE (?1 = 0 OR requester_id = ?2)
        AND (?3 = 'all' OR status = ?3) ORDER BY created_at DESC`).bind(ownOnly ? 1 : 0, caller.uid, url.searchParams.get('status') || 'all');
      const grantsQuery = db.prepare(`SELECT * FROM boardly_admin_access_grants WHERE (?1 = 0 OR user_id = ?2)
        AND (?3 = 0 OR (revoked_at IS NULL AND consumed_at IS NULL AND (expires_at IS NULL OR expires_at > ?4)))
        ORDER BY created_at DESC`).bind(ownOnly ? 1 : 0, caller.uid, activeOnly ? 1 : 0, now);
      const [requests, grants] = await Promise.all([requestsQuery.all(), grantsQuery.all()]);
      return reply({ ok: true, requests: requests.results.map(mapRequest), grants: grants.results.map(mapGrant), activeGrants: grants.results.filter(g => !g.revoked_at && !g.consumed_at && (g.expires_at == null || Number(g.expires_at) > now)).map(mapGrant) });
    }
    if (request.method !== 'POST') return deny('Method not allowed.', 405);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    if (path === '/api/admin/access-requests') {
      const permission = String(body.permission || '');
      const reason = String(body.reason || '').trim();
      const targetId = typeof body.targetId === 'string' && body.targetId.trim() ? body.targetId.trim().slice(0,128) : null;
      if (!ALL_PERMISSIONS.includes(permission as PermissionKey) || reason.length < 5 || reason.length > 2000) return deny('Invalid permission or reason.', 400);
      const existing = await db.prepare(`SELECT * FROM boardly_admin_access_requests WHERE requester_id = ?1 AND permission = ?2
        AND target_id IS ?3 AND status = 'pending' LIMIT 1`).bind(caller.uid,permission,targetId).first();
      if (existing) return reply({ ok: true, request: mapRequest(existing) });
      const id = crypto.randomUUID();
      const inserted = await db.prepare(`INSERT INTO boardly_admin_access_requests (id, requester_id, requester_email, requester_name, permission, target_id, target_label, reason, created_at)
        VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)`).bind(id, caller.uid, caller.email, caller.name, permission, targetId, String(body.targetLabel || '').slice(0,200), reason, now).run();
      if (!inserted.success) throw new Error('Request not saved.');
      const saved = await db.prepare('SELECT * FROM boardly_admin_access_requests WHERE id = ?1').bind(id).first();
      if (!saved) throw new Error('Request not saved.');
      return reply({ok:true,request:mapRequest(saved)});
    }
    if (!caller.superAdmin) return deny('Only Super Admin can approve, deny or revoke grants.');
    const decision = path.match(/^\/api\/admin\/access-requests\/([^/]+)\/(approve|deny)$/);
    if (decision) {
      const id = decodeURIComponent(decision[1]);
      const row = await db.prepare('SELECT * FROM boardly_admin_access_requests WHERE id = ?1').bind(id).first();
      if (!row || row.status !== 'pending') return deny('Request is no longer pending.',409);
      if (decision[2] === 'deny') {
        const result = await db.prepare(`UPDATE boardly_admin_access_requests SET status='denied', decided_by=?2, decided_at=?3, decision_note=?4 WHERE id=?1 AND status='pending'`)
          .bind(id,caller.uid,now,String(body.note || '').slice(0,2000)).run();
        return result.success && result.meta?.changes === 1 ? reply({ok:true}) : deny('Request is no longer pending.',409);
      }
      const duration = String(body.duration || '') as Duration;
      if (!Object.hasOwn(DURATIONS,duration)) return deny('Invalid grant duration.',400);
      if (duration === 'once' && row.permission === 'users.view' && !row.target_id) return deny('The full directory requires a timed grant. Use a one-time grant for a specific user.',400);
      const grantId = crypto.randomUUID();
      const expiresAt = duration === 'once' ? null : now + DURATIONS[duration];
      const results = await db.batch([
        db.prepare(`UPDATE boardly_admin_access_requests SET status='approved', decided_by=?2, decided_at=?3, duration=?4, grant_id=?5 WHERE id=?1 AND status='pending'`)
          .bind(id,caller.uid,now,duration,grantId),
        db.prepare(`INSERT INTO boardly_admin_access_grants (id, request_id, user_id, permission, target_id, duration, expires_at, created_at, granted_by)
          SELECT ?2,id,requester_id,permission,target_id,?3,?4,?5,?6 FROM boardly_admin_access_requests WHERE id=?1 AND grant_id=?2`)
          .bind(id,grantId,duration,expiresAt,now,caller.uid),
      ]);
      if (results.some(r => !r.success) || results[0].meta?.changes !== 1 || results[1].meta?.changes !== 1) return deny('Request is no longer pending.',409);
      return reply({ok:true});
    }
    const revoke = path.match(/^\/api\/admin\/access-grants\/([^/]+)\/revoke$/);
    if (revoke) {
      const id = decodeURIComponent(revoke[1]);
      const results = await db.batch([
        db.prepare('UPDATE boardly_admin_access_grants SET revoked_at=?2 WHERE id=?1 AND revoked_at IS NULL').bind(id,now),
        db.prepare("UPDATE boardly_admin_access_requests SET status='revoked' WHERE grant_id=?1 AND status='approved'").bind(id),
      ]);
      return results.every(r => r.success) && results[0].meta?.changes === 1 ? reply({ok:true}) : deny('Grant not found or already revoked.',409);
    }
    return deny('Access route not found.',404);
  } catch {
    return deny('Access storage unavailable. Please retry.',503);
  }
}

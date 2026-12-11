import { requireSuperAdmin } from '../../_utils/adminRoleGate';
import type { RewardsEnv } from '../../_utils/firestoreRestAdmin';

type Env = RewardsEnv & { BOARDLY_TRIAL_CONTACT_REVIEW?: string };
type ReviewRow = {
  id: number; prior_uid: string; attempt_uid: string; matched_email: number; matched_phone: number;
  first_seen_at: number; status: 'open' | 'reviewed' | 'dismissed'; resolved_at: number | null;
};
const json = (data: unknown,status = 200) => Response.json(data, { status,
  headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } });
export async function handleTrialContactReview(request: Request, env: Env, gate = requireSuperAdmin, now = Date.now()) {
  const url = new URL(request.url);
  if (!['GET','POST'].includes(request.method)) return json({ok:false},405);
  if (request.method === 'POST' && (url.origin !== 'https://boardly.cfd' ||
    request.headers.get('origin') !== url.origin ||
    !request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))) return json({ok:false},403);
  const auth = await gate({request,env});
  if (!auth.ok || !auth.caller?.superAdmin) return auth.blockedResponse || json({ok:false},403);
  if (env.BOARDLY_TRIAL_CONTACT_REVIEW !== '1') return json({ok:true,enabled:false,cases:[]});
  if (!env.DB) return json({ok:false,error:'Trial review is temporarily unavailable.'},503);
  const db = env.DB;
  try {
    if (request.method === 'POST') {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== 'object' || !Number.isSafeInteger(body.id) || body.id < 1 ||
        !['reviewed','dismissed'].includes(body.status) ||
        Object.keys(body).some(k => k !== 'id' && k !== 'status')) return json({ok:false,error:'Choose a valid review decision.'},400);
      const update = await db.prepare(`UPDATE boardly_trial_contact_reviews
        SET status=?2, reviewer_uid=?3, resolved_at=?4 WHERE id=?1 AND status='open'`)
        .bind(body.id,body.status,auth.caller.uid,now).run();
      if (!update.success) throw new Error('Review status not saved');
      if (update.meta?.changes !== 1) return json({ok:false,error:'This case is already closed or no longer available.'},409);
      return json({ok:true});
    }
    const filter = url.searchParams.get('status') ?? 'open';
    const before = Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER);
    if (!['open','reviewed','dismissed'].includes(filter) || !Number.isSafeInteger(before) || before < 1) return json({ok:false},400);
    const result = await db.prepare(`SELECT id,prior_uid,attempt_uid,matched_email,matched_phone,first_seen_at,status,resolved_at
      FROM boardly_trial_contact_reviews WHERE status=?1 AND id<?2 ORDER BY id DESC LIMIT 26`)
      .bind(filter,before).all<ReviewRow>();
    if (!Array.isArray(result.results) || ('success' in result && result.success === false)) throw new Error('Review list unavailable');
    const cases = result.results.slice(0,25);
    return json({ok:true,enabled:true,cases,next:result.results.length > 25 ? cases.at(-1)?.id ?? null : null});
  } catch {
    return json({ok:false,error:'Trial review is temporarily unavailable.'},503);
  }
}
export const onRequest = ({request,env}: {request:Request;env:Env}) => handleTrialContactReview(request,env);

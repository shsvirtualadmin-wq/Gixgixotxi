import { requireSuperAdmin } from '../../_utils/adminRoleGate';
import { ensureMockEmailTables, mockEmailKindEnd, mockEmailPreview, selectMockEmailEvent, validMockId, validMockKind, type MockEmailEnv } from '../../_utils/mockExamEmail';
const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' };
const json = (data: unknown, status = 200) => Response.json(data, {status, headers});
export async function handleMockExamEmailAdmin(request: Request, env: MockEmailEnv, now = Date.now(), gate = requireSuperAdmin) {
  const url = new URL(request.url);
  if (url.origin !== 'https://boardly.cfd' || !['GET','POST'].includes(request.method)) return json({ok:false},404);
  if (request.method === 'POST' && request.headers.get('Origin') !== url.origin) return json({ok:false},403);
  const auth = await gate({request,env});
  if (!auth.ok) return auth.blockedResponse || json({ok:false},403);
  const db = env.DB;
  if (!db) return json({ok:false},503);
  const id = url.searchParams.get('testId');
  const kind = url.searchParams.get('kind');
  if (!validMockId(id) || !validMockKind(kind)) return json({ok:false,error:'Select a mock and message type.'},400);
  try {
    await ensureMockEmailTables(db);
    const campaign = await db.prepare(`SELECT c.state,c.send_at AS sendAt,
      (SELECT COUNT(*) FROM boardly_mock_email_outbox o WHERE o.test_id=c.test_id AND o.kind=c.kind AND o.state='queued') AS queued
      FROM boardly_mock_email_campaign c WHERE c.test_id=?1 AND c.kind=?2`)
      .bind(id,kind).first();
    if (request.method === 'POST') {
      const body = await request.json().catch(()=>null);
      if (body?.action === 'cancel') {
        await db.prepare("UPDATE boardly_mock_email_campaign SET state='cancelled' WHERE test_id=?1 AND kind=?2 AND state='scheduled'").bind(id,kind).run();
        return json({ok:true});
      }
      const event = await selectMockEmailEvent(db,id,now);
      if (!event || !Number.isSafeInteger(body?.sendAt) || body.sendAt < Math.max(now + 5*60_000,event.opensAt) ||
        body.sendAt >= mockEmailKindEnd(event,kind) - 5*60_000 ||
        (kind !== 'announcement' && body.sendAt < mockEmailKindEnd(event,kind) - 24*60*60_000) || body.startsAt !== event.startsAt ||
        body.opensAt !== event.opensAt || body.closesAt !== event.closesAt || body.title !== event.title ||
        body.action !== 'schedule' || body.reviewed !== true) return json({ok:false,error:'Review the current mock and choose a send time at least five minutes ahead of the deadline.'},409);
      const saved = await db.prepare(`INSERT INTO boardly_mock_email_campaign VALUES(?1,?2,?3,?4,?5,?6,?7,?8,'scheduled')
        ON CONFLICT(test_id,kind) DO NOTHING`).bind(id,kind,event.title,event.opensAt,event.closesAt,event.startsAt,body.sendAt,now).run();
      return saved.meta?.changes === 1 ? json({ok:true}) : json({ok:false,error:'A campaign already exists for this mock and message type.'},409);
    }
    const event = await selectMockEmailEvent(db,id,now);
    return json({ok:true,event,preview:event ? mockEmailPreview(event,kind) : null,campaign});
  } catch { return json({ok:false,error:'Mock email settings are temporarily unavailable.'},503); }
}
export const onRequest = (context:{request:Request;env:MockEmailEnv}) => handleMockExamEmailAdmin(context.request,context.env);

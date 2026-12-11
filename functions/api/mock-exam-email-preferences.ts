import { DEFAULT_FIREBASE_PROJECT_ID, verifyFirebaseIdToken } from '../_utils/firestoreRestAdmin';
import { ensureMockEmailTables, writeMockConsent, type MockEmailEnv } from '../_utils/mockExamEmail';
import { practiceEmailHash } from '../_utils/practiceEmailCampaign';
const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' };
const json = (data: unknown, status = 200) => Response.json(data,{status,headers});
const page = (done: boolean) => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Boardly mock emails</title><main><h1>Boardly mock emails</h1>${done ? '<p>You unsubscribed from these mock exam emails.</p>' : '<p>Stop receiving this type of mock exam email?</p><form method="POST"><button name="List-Unsubscribe" value="One-Click">Unsubscribe</button></form>'}</main></html>`, {headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",'Referrer-Policy':'no-referrer'}});
export async function handleMockEmailPreferences(request:Request, env:MockEmailEnv, verify = verifyFirebaseIdToken, now = Date.now()) {
  const url = new URL(request.url);
  if (url.origin !== 'https://boardly.cfd') return json({ok:false},404);
  const un = url.searchParams.get('unsubscribe');
  const db = env.DB;
  if (!db) return json({ok:false},503);
  try {
    if (un !== null) {
      if (!/^[a-f0-9]{48}$/.test(un)) return json({ok:false},404);
      if (request.method === 'GET') return page(false);
      if (request.method !== 'POST' || !request.body) return json({ok:false},405);
      const mime = request.headers.get('Content-Type') || '';
      if (!/^(application\/x-www-form-urlencoded|multipart\/form-data)(?:;|$)/i.test(mime)) return json({ok:false},400);
      const reader = request.body.getReader();
      let size = 0, body = '';
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if ((size += chunk.value.length) > 256) { await reader.cancel(); return json({ok:false},400); }
        body += new TextDecoder().decode(chunk.value);
      }
      if (!(mime.startsWith('application/') && new URLSearchParams(body).get('List-Unsubscribe') === 'One-Click') &&
          !(mime.startsWith('multipart/') && /name="List-Unsubscribe"\r?\n\r?\nOne-Click\r?\n/.test(body))) return json({ok:false},400);
      await ensureMockEmailTables(db);
      await db.prepare('DELETE FROM boardly_mock_email_optin WHERE token=?1').bind(un).run();
      return page(true);
    }
    if (!['GET','PUT'].includes(request.method)) return json({ok:false},405);
    if (request.method === 'PUT' && request.headers.get('Origin') !== url.origin) return json({ok:false},403);
    const who = await verify(request.headers.get('authorization'),env.FIREBASE_PROJECT_ID||env.VITE_FIREBASE_PROJECT_ID||DEFAULT_FIREBASE_PROJECT_ID,env);
    if (!who?.uid || who.uid.startsWith('guest_') || who.signInProvider === 'anonymous' || !who.email || !who.emailVerified) return json({ok:false},401);
    await ensureMockEmailTables(db);
    if (request.method === 'PUT') {
      const audience = url.searchParams.get('audience');
      const on = url.searchParams.get('subscribe');
      if ((audience !== 'announcements' && audience !== 'registered') || (on !== '1' && on !== '0')) return json({ok:false},400);
      await writeMockConsent(db,who.uid,audience,who.email,now,on === '1');
    }
    const {results} = await db.prepare('SELECT audience,address_hash FROM boardly_mock_email_optin WHERE uid=?1').bind(who.uid).all<{audience:string,address_hash:string}>();
    const hash = await practiceEmailHash(who.email);
    const opted = (audience:string) => results.some((r) => r.audience === audience && r.address_hash === hash);
    return json({ok:true,announcements:opted('announcements'),registered:opted('registered')});
  } catch { return json({ok:false},503); }
}
export const onRequest = (context:{request:Request;env:MockEmailEnv}) => handleMockEmailPreferences(context.request,context.env);

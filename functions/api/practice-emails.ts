import { DEFAULT_FIREBASE_PROJECT_ID, verifyFirebaseIdToken } from '../_utils/firestoreRestAdmin';
import {
  boardlyOrigin, ensurePracticeSubscriptions, newUnsubscribeToken, practiceEmailHash,
  type PracticeEmailEnv,
} from '../_utils/practiceEmailCampaign';

function json(data: unknown, status=200) {
  return Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex'}});
}
function page(text:string, token?:string) {
  const body=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Boardly practice emails</title><body><main><h1>Boardly practice emails</h1><p>${text}</p>${token ? `<form method="POST"><button type="submit" name="List-Unsubscribe" value="One-Click">Unsubscribe</button></form>` : '<p><a href="https://boardly.cfd">Back to Boardly</a></p>'}</main></body></html>`;
  return new Response(body,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'none'; form-action 'self'; base-uri 'none'",'Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'}});
}

async function ensureConsentChoices(db:NonNullable<PracticeEmailEnv['DB']>) {
  const outcome=await db.prepare('CREATE TABLE IF NOT EXISTS practice_email_prompt_declines (uid TEXT PRIMARY KEY)').run();
  if (!outcome.success) throw new Error('Practice consent storage unavailable');
}

export async function handlePracticeEmailSettings(request:Request, env:PracticeEmailEnv, verify=verifyFirebaseIdToken) {
  const url=new URL(request.url);
  const production=url.origin===boardlyOrigin;
  const token=url.searchParams.get('unsubscribe');
  if (token!==null) {
    if (!production || !/^[0-9a-f]{48}$/.test(token)) return json({ok:false},404);
    if (request.method==='GET') return page('Stop receiving daily practice emails?',token);
    if (request.method!=='POST') return json({ok:false},405);
    if (!env.DB) return json({ok:false},503);
    if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded') ||
      Number(request.headers.get('content-length')||0)>128) return json({ok:false},400);
    const reader=request.body?.getReader();
    if (!reader) return json({ok:false},400);
    let body='', size=0;
    for (;;) {
      const part=await reader.read();
      if (part.done) break;
      size+=part.value.byteLength;
      if (size>128) { await reader.cancel(); return json({ok:false},400); }
      body+=new TextDecoder().decode(part.value);
    }
    if (new URLSearchParams(body).get('List-Unsubscribe')!=='One-Click') return json({ok:false},400);
    try {
      await ensurePracticeSubscriptions(env.DB);
      await ensureConsentChoices(env.DB);
      const results=await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO practice_email_prompt_declines (uid) SELECT uid FROM practice_email_subscriptions WHERE unsubscribe_token=?1').bind(token),
        env.DB.prepare('DELETE FROM practice_email_subscriptions WHERE unsubscribe_token=?1').bind(token),
      ]);
      if (results.some(result=>!result.success)) throw new Error('Could not unsubscribe');
      return page('You’re unsubscribed. You won’t receive daily practice emails.');
    } catch {return json({ok:false},503);}
  }
  if (request.method!=='GET' && request.method!=='PUT') return json({ok:false},405);
  const prompt=url.searchParams.get('prompt')==='1';
  const available=production && (env.DAILY_PRACTICE_EMAILS==='1' || env.PRACTICE_EMAIL_ENROLLMENT==='1');
  if (!production && request.method==='GET') return json({ok:true,available:false,subscribed:false});
  if (!production || !env.DB) return json({ok:false},503);
  if (request.method==='PUT' && request.headers.get('origin')!==url.origin) return json({ok:false},403);
  const actor=await verify(request.headers.get('authorization'),
    env.FIREBASE_PROJECT_ID||env.VITE_FIREBASE_PROJECT_ID||DEFAULT_FIREBASE_PROJECT_ID,env).catch(()=>null);
  if (!actor?.uid || actor.uid.startsWith('guest_') || actor.signInProvider==='anonymous' ||
    !actor.email || !(actor.emailVerified||actor.hasGoogleProvider)) return json({ok:false},401);
  try {
    const db=env.DB;
    await ensurePracticeSubscriptions(db);
    if (prompt && available) await ensureConsentChoices(db);
    if (request.method==='PUT') {
      const preference=url.searchParams.get('subscribe');
      if (preference==='skip' && prompt && available) {
        const declined=await db.prepare('INSERT OR IGNORE INTO practice_email_prompt_declines (uid) VALUES (?1)').bind(actor.uid).run();
        return declined.success ? json({ok:true,available,subscribed:false,showPrompt:false}) : json({ok:false},503);
      }
      if (preference!=='0' && preference!=='1') return json({ok:false},400);
      if (preference==='1' && !available) return json({ok:false},503);
      if (preference==='0') {
        await ensureConsentChoices(db);
        const results=await db.batch([
          db.prepare('INSERT OR IGNORE INTO practice_email_prompt_declines (uid) VALUES (?1)').bind(actor.uid),
          db.prepare('DELETE FROM practice_email_subscriptions WHERE uid=?1').bind(actor.uid),
        ]);
        if (results.some(result=>!result.success)) throw new Error('Could not unsubscribe');
      } else {
        const email=await practiceEmailHash(actor.email);
        await db.prepare(`INSERT INTO practice_email_subscriptions(uid,address_hash,unsubscribe_token,opted_in_at)
          VALUES (?1,?2,?3,?4)
          ON CONFLICT(uid) DO UPDATE SET address_hash=excluded.address_hash, unsubscribe_token=excluded.unsubscribe_token,
            opted_in_at=excluded.opted_in_at WHERE address_hash != excluded.address_hash`)
          .bind(actor.uid,email,newUnsubscribeToken(),Date.now()).run();
      }
    }
    const row=await db.prepare('SELECT address_hash FROM practice_email_subscriptions WHERE uid=?1')
      .bind(actor.uid).first<{address_hash:string}>();
    const subscribed=row?.address_hash===await practiceEmailHash(actor.email);
    const showPrompt=prompt && available && !row && !await db.prepare('SELECT 1 FROM practice_email_prompt_declines WHERE uid=?1').bind(actor.uid).first();
    return json({ok:true,available,subscribed,...(prompt ? {showPrompt} : {})});
  } catch { return json({ok:false},503); }
}
export const onRequest=(context:{request:Request;env?:PracticeEmailEnv})=>
  handlePracticeEmailSettings(context.request,context.env||{});

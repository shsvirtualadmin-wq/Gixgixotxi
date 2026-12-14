import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { dispatchMockEmail, ensureMockEmailTables, mockEmailPreview, writeMockConsent } from '../functions/_utils/mockExamEmail';
import { handleMockExamEmailAdmin } from '../functions/api/admin/mock-exam-email';
import { handleMockEmailPreferences } from '../functions/api/mock-exam-email-preferences';
import { handleMockEmailRun } from '../functions/api/internal/mock-exam-email-run';
import { signMockTrigger, mockTriggerPath } from '../functions/_utils/mockEmailTrigger';

const origin = 'https://boardly.cfd';
const now = Date.parse('2026-12-11T14:00:00Z');
const ids = { a: 'mock_demo', b: 'mock_second' };
const event = { id:ids.a, title:'Boardly Mock', startsAt:now+3600000, opensAt:now-60_000, closesAt:now+1_800_000 };
const signedIn = (uid: string) => ({uid,email:`${uid}@example.test`,emailVerified:true,disabled:false});
const lookup = async (uid:string)=>({ok:true as const,user:signedIn(uid)});
const gate = async ()=>({ok:true,caller:null,blockedResponse:null});
const prefs = origin+'/api/mock-exam-email-preferences';
async function setup() {
  const engine=new DatabaseSync(':memory:');
  engine.exec(`CREATE TABLE captain_tests (id TEXT PRIMARY KEY,title TEXT NOT NULL, start_at INTEGER,visibility TEXT,status TEXT,
    status_mode TEXT,results_finalised INTEGER,question_count INTEGER,end_at INTEGER)`);
  function prepare(query: string) {
    const stmt=()=>engine.prepare(query);
    const then=(args:any[])=>({run:async()=>({success:true,meta:{changes:Number(stmt().run(...args).changes)}}),
      first:async()=>stmt().get(...args)||null,all:async()=>({results:stmt().all(...args)})});
    return {...then([]),bind:(...args:any[])=>then(args)};
  }
  const db={prepare,batch:async (s:any[])=>{engine.exec('BEGIN');try{const r=[];for(const q of s)r.push(await q.run());engine.exec('COMMIT');return r;}catch(e){engine.exec('ROLLBACK');throw e;}}};
  const env={DB:db as any, MOCK_EXAM_EMAILS:'1',MOCK_EXAM_EMAIL_DAILY_CAP:'60',RESEND_API_KEY:'fixture-key',MOCK_EXAM_EMAIL_VERIFIED_FROM:'Boardly <mail@boardly.cfd>'};
  await ensureMockEmailTables(env.DB);
  await assert.doesNotReject(async ()=> {
    for(const id of Object.values(ids)){engine.prepare("INSERT INTO captain_tests VALUES (?,?,?,'public','published','auto',0,20,NULL)").run(id,event.title,event.startsAt);}
    const {ensureRegistrationTables}=await import('../cloudflare/grandLineRegistration.js');
    await ensureRegistrationTables(db);
    for(const id of Object.values(ids))engine.prepare('INSERT INTO grand_line_registration_windows VALUES (?,?,?)').run(id,event.opensAt,event.closesAt);
  });
  function admin(kind:string, body?:Record<string,unknown>, id=event.id) {
    const href=`${origin}/api/admin/mock-exam-email?testId=${id}&kind=${kind}`;
    return handleMockExamEmailAdmin(new Request(href,{method:body?'POST':'GET',headers:{Origin:origin},
      body:body?JSON.stringify(body):undefined}),env,now,gate as any);
  }
  const sendAt=now+10*60_000;
  const schedule=(kind:string, id=event.id)=>admin(kind,{...event,action:'schedule',sendAt,reviewed:true},id);
  const consent=(uid:string,audience:string)=>writeMockConsent(env.DB,uid,audience,signedIn(uid).email,now,true);
  return {db,engine,env,consent,admin,sendAt,schedule};
}

test('admin previews exact times, requires review of fresh published registration, and does not send',async()=>{
  const {admin,schedule,sendAt}=await setup();
  const preview=await (await admin('last-call')).json();
  assert.match(preview.preview.subject,/Last call: Boardly Mock at .*PKT/);
  assert.match(preview.preview.preheader,/7:30|19:30/);
  assert.match(preview.preview.preheader,/PKT/);
  assert.match(preview.preview.text,/https:\/\/boardly.cfd\/grand-line\/test\/mock_demo/);
  assert.equal((await admin('announcement',{...event,title:'old title',action:'schedule',sendAt,reviewed:true})).status,409);
  assert.equal((await admin('announcement',{...event,action:'schedule',sendAt,reviewed:false})).status,409);
  assert.equal((await schedule('announcement')).status,200);
  assert.equal((await schedule('announcement')).status,409);
  assert.equal((await admin('announcement',{action:'cancel'})).status,200);
  assert.equal((await (await admin('announcement')).json()).campaign.state,'cancelled');
});
test('dispatch separates opt-in registration audiences, honors latest registration and cannot resend',async()=>{
  const {env,consent,engine,sendAt,schedule}=await setup();
  for(const [uid,audience] of [['one','announcements'],['two','announcements'],['two','registered'],['three','registered'],['guest_demo','registered']])await consent(uid,audience);
  for(const uid of ['two','guest_demo'])engine.prepare('INSERT INTO grand_line_registrations VALUES (?,?,?)').run(event.id,uid,now);
  await schedule('announcement'); await schedule('registered');
  const sent:any[]=[];
  const send=async (_:any,msg:any)=>{sent.push(msg);return 'queued' as const;};
  const deps={lookup,send,clock:()=>sendAt};
  assert.equal((await dispatchMockEmail(env,sendAt,deps)).queued,2);
  await dispatchMockEmail(env,sendAt,deps);
  assert.deepEqual(sent.map(x=>x.to),['one@example.test','two@example.test']);
  assert.notEqual(sent[0].key,sent[1].key);
  assert.match(sent[0].headers['List-Unsubscribe'],/unsubscribe=/);
  assert.match(sent[1].text,/View your mock/);
});

test('dry-run/default-off, cap, changed schedule and changed address do not send',async()=>{
  const {env,consent,engine,sendAt,schedule}=await setup();
  await consent('a_changed','announcements'); await consent('b_eligible','announcements'); await consent('c_over','announcements');
  await schedule('announcement'); await schedule('last-call',ids.b);
  engine.prepare('UPDATE captain_tests SET start_at=? WHERE id=?').run(event.startsAt+1000,ids.b);
  const sent:string[]=[];
  const send=async (_:any,msg:any)=>{sent.push(msg.to);return 'queued' as const;};
  const deps={send,clock:()=>sendAt,lookup:async (uid:string)=>uid==='a_changed'?lookup('changed'):lookup(uid)};
  assert.equal((await dispatchMockEmail({...env,MOCK_EXAM_EMAILS:'0'},sendAt,deps)).queued,0);
  assert.equal((await dispatchMockEmail({...env,MOCK_EXAM_EMAIL_DAILY_CAP:'1'},sendAt,deps)).queued,1);
  assert.deepEqual(sent,['b_eligible@example.test']);
  const secret='d'.repeat(64); const timestamp=String(sendAt),mode='dry-run';
  const signature=await signMockTrigger(secret,timestamp,mode);
  const req=new Request(origin+mockTriggerPath,{method:'POST',headers:{'X-Boardly-Scheduled-At':timestamp,'X-Boardly-Mock-Mode':mode,'X-Boardly-Mock-Signature':signature}});
  const response=await handleMockEmailRun(req,{...env,PRACTICE_SCHEDULER_SECRET:secret},sendAt,async()=>{throw Error('must not dispatch');});
  assert.equal((await response.json()).mode,'dry-run');
});
test('unsubscribe GET is nonmutating; POST disables only its selected category',async()=>{
  const {env,engine,consent}=await setup(); await consent('u','registered'); await consent('u','announcements');
  const token=(engine.prepare("SELECT token FROM boardly_mock_email_optin WHERE audience='registered'").get() as any).token;
  const url=prefs+'?unsubscribe='+token;
  const read=()=>engine.prepare('SELECT audience FROM boardly_mock_email_optin ORDER BY audience').all().map(r=>r.audience);
  assert.equal((await handleMockEmailPreferences(new Request(url),env)).status,200);
  assert.deepEqual(read(),['announcements','registered']);
  assert.equal((await handleMockEmailPreferences(new Request(url,{method:'POST',body:new URLSearchParams({'List-Unsubscribe':'One-Click'})}),env)).status,200);
  assert.deepEqual(read(),['announcements']);
});

test('automatic Arena notices respect cancellation, registration windows and repeat ticks',async()=>{
 const {env,engine,consent}=await setup();
 await consent('student','announcements');
 engine.prepare('UPDATE captain_tests SET start_at=? WHERE id=?').run(now+5*3600000,ids.b);
 engine.prepare('UPDATE grand_line_registration_windows SET closes_at=? WHERE test_id=?').run(now+4*3600000,ids.b);
 const settings={...env,MOCK_EXAM_AUTO_SCHEDULE:'1'};
 const messages:string[]=[];
 const deps={lookup,clock:()=>now,send:async(_:unknown,m:{subject:string})=>{messages.push(m.subject);return 'queued' as const}};
 assert.equal((await dispatchMockEmail(settings,now,deps)).queued,2);
 assert.ok(messages.some(s=>s.startsWith('Last call')));
 assert.ok(messages.some(s=>s.startsWith('Registration open')));
 assert.equal((await dispatchMockEmail(settings,now,deps)).queued,0);
 engine.exec("UPDATE boardly_mock_email_campaign SET state='cancelled'");
 await dispatchMockEmail(settings,now,deps);
 assert.equal(engine.prepare("SELECT 1 FROM boardly_mock_email_campaign WHERE state='scheduled'").get(),undefined);
});

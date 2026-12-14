import {test} from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {handlePracticeEmailSettings} from '../functions/api/practice-emails.ts';
import {dispatchDailyPracticeEmails, practiceDay, practiceEmailHash} from '../functions/_utils/practiceEmailCampaign.ts';

const origin='https://boardly.cfd', path=origin+'/api/practice-emails';
function setup() {
 const engine=new DatabaseSync(':memory:');
 const db={
  async batch(statements) {
   engine.exec('BEGIN');
   try { const results=[]; for (const statement of statements) results.push(await statement.run()); engine.exec('COMMIT'); return results; }
   catch (error) { engine.exec('ROLLBACK'); throw error; }
  },
  prepare(query) {
   const sql=engine.prepare(query);
   const statement=(args)=>({
    run:async()=>{const r=sql.run(...args);return {success:true,meta:{changes:Number(r.changes)}};},
    first:async()=>sql.get(...args)||null,
    all:async()=>({results:sql.all(...args)}),
   });
   return {...statement([]),bind:(...values)=>statement(/\?[0-9]/.test(query)?[Object.fromEntries(values.map((v,i)=>[String(i+1),v]))]:values)};
  },
 };
 const env={DB:db,DAILY_PRACTICE_EMAILS:'1',RESEND_API_KEY:'mock-key',DAILY_PRACTICE_CAP:'2'};
 const tok=(header)=>Promise.resolve(header==='Bearer verified'?{uid:'s',email:'student@example.test',emailVerified:true}:
   header==='Bearer unverified'?{uid:'u',email:'other@example.test',emailVerified:false}:null);
 const pref=(r)=>handlePracticeEmailSettings(r,env,tok);
 return {env,pref,engine};
}
const put=(on,token='verified',host=origin,where=host)=>new Request(host+'/api/practice-emails?subscribe='+(on?'1':'0'), {
 method:'PUT', headers:{Origin:where,Authorization:'Bearer '+token},
});
const lookup=async (uid)=>({ok:true,user:{uid,email:'student@example.test',emailVerified:true}});
test('digital consent is explicit, idempotent, and tied to a verified address',async()=>{
 const f=setup();
 const r=await f.pref(new Request(path,{headers:{Authorization:'Bearer verified'}}));
 assert.deepEqual(await r.json(),{ok:true,available:true,subscribed:false});
 assert.equal((await f.pref(put(true,'unverified'))).status,401);
 assert.equal((await f.pref(put(true,'verified',origin,'https://elsewhere.example'))).status,403);
 assert.equal((await f.pref(put(true,'verified','https://preview.scholario.pages.dev'))).status,503);
 assert.deepEqual(await (await f.pref(put(true))).json(),{ok:true,available:true,subscribed:true});
 const first=f.engine.prepare('select * from practice_email_subscriptions where uid=?').get('s');
 assert.equal(first.address_hash,await practiceEmailHash('student@example.test'));
 assert.notEqual(first.address_hash,'student@example.test');
 await f.pref(put(true));
 assert.equal(f.engine.prepare('select unsubscribe_token from practice_email_subscriptions where uid=?').get('s').unsubscribe_token,first.unsubscribe_token);
});
test('unsubscribe GET is safe for scanners; one-click POST removes consent even when paused',async()=>{
 const f=setup();await f.pref(put(true));
 const token=f.engine.prepare('select unsubscribe_token from practice_email_subscriptions').get().unsubscribe_token;
 const link=path+'?unsubscribe='+token;
 assert.match(await (await f.pref(new Request(link))).text(),/Unsubscribe/);
 assert.ok(f.engine.prepare('select 1 from practice_email_subscriptions').get());
 f.env.DAILY_PRACTICE_EMAILS='0';
 const request=new Request(link,{method:'POST',body:new URLSearchParams({'List-Unsubscribe':'One-Click'})});
 assert.match(await (await f.pref(request)).text(),/unsubscribed/);
 assert.equal(f.engine.prepare('select 1 from practice_email_subscriptions').get(),undefined);
});
test('worker sends only to opt-ins, is bounded, and does not send twice on a scheduler retry',async()=>{
 const f=setup();await f.pref(put(true));
 const messages=[], t=Date.now()+1000;
 const d={lookup,send:async(_e,m)=>{messages.push(m);return 'queued';}};
 assert.deepEqual(await dispatchDailyPracticeEmails(f.env,t,d),{considered:1,queued:1});
 assert.deepEqual(await dispatchDailyPracticeEmails(f.env,t+1000,d),{considered:0,queued:0});
 assert.match(messages[0].headers['List-Unsubscribe'],/^<https:\/\/boardly\.cfd\/api\/practice-emails\?unsubscribe=[0-9a-f]{48}>$/);
 assert.equal(messages[0].headers['List-Unsubscribe-Post'],'List-Unsubscribe=One-Click');
 assert.equal(messages[0].to,'student@example.test');
 assert.equal(practiceDay(Date.parse('2026-12-09T19:15:00Z')),'2026-12-10');
});
test('an address change voids earlier consent and a disabled sender sends nothing',async()=>{
 const f=setup();await f.pref(put(true));
 const t=Date.now()+1000;
 const send=async()=>{throw new Error('unexpected send')};
 assert.deepEqual(await dispatchDailyPracticeEmails({...f.env,DAILY_PRACTICE_CAP:'0'},t,{lookup,send}),{considered:0,queued:0});
 assert.ok(f.engine.prepare('select 1 from practice_email_subscriptions').get());
 const changed=async uid=>({ok:true,user:{uid,email:'different@example.test',emailVerified:true}});
 assert.deepEqual(await dispatchDailyPracticeEmails(f.env,t,{lookup:changed,send}),{considered:0,queued:0});
 assert.equal(f.engine.prepare('select 1 from practice_email_subscriptions').get(),undefined);
});

import { handlePracticeEmailRun } from '../functions/api/internal/practice-email-run.ts';
import { practiceTriggerPath, signPracticeTrigger } from '../functions/_utils/practiceEmailTrigger.ts';

test('scheduler dry run is signed, production-only, fresh, read-only, and cannot be switched to sending', async () => {
  const now = Date.now();
  const secret = 'a'.repeat(64);
  const f = setup();
  const env = { ...f.env, PRACTICE_SCHEDULER_SECRET: secret, DAILY_PRACTICE_EMAILS: '0' };
  const time = String(now);
  const signature = await signPracticeTrigger(secret, time, 'dry-run');
  const makeRequest = (changes = {}, host = origin) => new Request(host + practiceTriggerPath, {
    method: 'POST',
    headers: { 'X-Boardly-Scheduled-At': time, 'X-Boardly-Practice-Mode': 'dry-run', 'X-Boardly-Practice-Signature': signature, ...changes },
  });
  const deps = { origin, dispatch: async () => assert.fail('Dry runs must never dispatch') };
  assert.equal((await handlePracticeEmailRun(makeRequest({}, 'https://preview.scholario.pages.dev'), env, now, deps)).status,404);
  assert.equal((await handlePracticeEmailRun(makeRequest({ 'X-Boardly-Practice-Mode': 'send' }), env, now, deps)).status,404);
  assert.equal((await handlePracticeEmailRun(makeRequest(), env, now + 181_000, deps)).status,404);
  assert.deepEqual(await (await handlePracticeEmailRun(makeRequest(), env, now, deps)).json(), {
    ok:true, mode:'dry-run', database:true, resendConfigured:true, firebaseConfigured:false, sendingEnabled:false,
  });
  const sendSig = await signPracticeTrigger(secret, time, 'send');
  const off = await handlePracticeEmailRun(makeRequest({ 'X-Boardly-Practice-Mode': 'send', 'X-Boardly-Practice-Signature': sendSig }), env, now, deps);
  assert.equal(off.status,503);
  assert.equal((await off.json()).disabled,true);
  assert.equal(f.engine.prepare("SELECT count(*) AS total FROM sqlite_master WHERE type='table'").get().total,0);
});

const consentPrompt=(action)=>new Request(path+'?prompt=1'+(action?'&subscribe='+action:''),{
 method:action?'PUT':'GET',headers:{Origin:origin,Authorization:'Bearer verified'},
});
test('sign-in consent is explicit and never enables the scheduler',async()=>{
 const f=setup(); f.env.DAILY_PRACTICE_EMAILS='0'; f.env.PRACTICE_EMAIL_ENROLLMENT='1';
 assert.deepEqual(await (await f.pref(consentPrompt())).json(),{ok:true,available:true,subscribed:false,showPrompt:true});
 assert.equal(f.engine.prepare('SELECT count(*) AS n FROM practice_email_subscriptions').get().n,0);
 assert.deepEqual(await (await f.pref(consentPrompt('skip'))).json(),{ok:true,available:true,subscribed:false,showPrompt:false});
 assert.equal((await (await f.pref(consentPrompt())).json()).showPrompt,false);
 assert.equal(f.engine.prepare('SELECT count(*) AS n FROM practice_email_subscriptions').get().n,0);
 assert.equal((await (await f.pref(put(true))).json()).subscribed,true);
 assert.equal((await (await f.pref(consentPrompt())).json()).showPrompt,false);
 assert.deepEqual(await dispatchDailyPracticeEmails(f.env,Date.now(),{lookup,send:async()=>assert.fail('enrollment cannot enable delivery')}),{considered:0,queued:0});
});
test('in-app and one-click unsubscribe do not prompt again; dark features remain off',async()=>{
 const f=setup(); await f.pref(consentPrompt('1'));
 assert.equal((await f.pref(put(false))).status,200);
 assert.equal((await (await f.pref(consentPrompt())).json()).showPrompt,false);
 const g=setup(); await g.pref(consentPrompt('1'));
 const {unsubscribe_token}=g.engine.prepare('SELECT unsubscribe_token FROM practice_email_subscriptions').get();
 const request=new Request(path+'?unsubscribe='+unsubscribe_token,{method:'POST',body:new URLSearchParams({'List-Unsubscribe':'One-Click'})});
 assert.equal((await g.pref(request)).status,200);
 assert.equal((await (await g.pref(consentPrompt())).json()).showPrompt,false);
 g.env.DAILY_PRACTICE_EMAILS='0';
 const paused=await (await g.pref(consentPrompt())).json();
 assert.equal(paused.showPrompt,false);
 assert.equal(paused.available,false);
});

test('practice activity and unavailable activity checks suppress reminders',async()=>{
 const f=setup();await f.pref(put(true));
 const t=Date.now()+1000;
 for(const practiced of [async()=>true,async()=>{throw Error('offline')}]) {
  assert.deepEqual(await dispatchDailyPracticeEmails(f.env,t,{lookup,practiced,send:async()=>assert.fail()}),{considered:0,queued:0});
 }
});

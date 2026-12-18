import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleAdminStudentPlan, parseStudentPlanGrant } from '../functions/_utils/adminStudentPlanGrant.ts';
import { sendVerifiedProductEmail } from '../functions/_utils/verifiedProductEmail.ts';
import { getSubscriptionPlan, parsePlanExpiryMs } from '../src/lib/planTier.ts';
import { inspectServiceAccountForCustomToken } from '../functions/_utils/firestoreRestAdmin.ts';
const now = Date.parse('2026-12-09T12:00:00Z');
const uid = 'student_fixture';
const origin = 'https://boardly.cfd';
const requestId='1f3187c1-1234-41c7-a328-ffb4015cd172';
const expires=now+30*86400000;
const grant = { plan:'plus', expectedPlan:'free', billingCycle:'monthly', expiresAtMs:expires, requestId };
const req = (data=grant, host=origin, header='root', sentOrigin=host) => new Request(host+'/api/admin/users/'+uid+'/plan', {
  method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+header,Origin:sentOrigin},body:JSON.stringify(data),
});
function fixture() {
  const data=new Map([['users/'+uid,{plan:'free',email:'edited@example.test', role:'student'}]]);
  let sends=0;
  const verify=(header)=>Promise.resolve(
    header==='Bearer root' ? {uid:'root',email:'owner@example.test',emailVerified:true,superAdmin:true} :
    header==='Bearer admin' ? {uid:'admin',email:'admin@example.test',emailVerified:true,admin:true} : null);
  const firestore={
    getDoc:async path=>data.get(path)??null,
    setDoc:async(path, fields)=>{assert.match(path,/^adminPlanGrantEvents\//);data.set(path,{...data.get(path),...fields});},
    async runTransaction(fn) {
      const writes=[];
      const returned=await fn({
        getDoc:async path=>data.get(path)??null,
        setDoc:(path,value,merge)=>writes.push([path,merge?{...data.get(path),...value}:value]),
        createDoc:(path,value)=>{assert.ok(!data.has(path));writes.push([path,value]);},
      });
      writes.forEach(([k,v])=>data.set(k,v));return returned;
    },
  };
  const keys=new Set();
  const deps={
    now, firestore, verify, verifiedSession:async()=>true,
    resolveAccount:async u => ({ok:true,user:{uid:u,email:'verified@example.test',emailVerified:true}}),
    notify:async (_,email)=>{
      assert.equal(email.to,'verified@example.test');
      assert.match(email.subject,/Boardly Pro/);
      assert.match(email.text,/No payment was taken/);
      assert.equal(getSubscriptionPlan(data.get('users/'+uid),now),'plus');
      if (!keys.has(email.key)) sends++;
      keys.add(email.key);
      return 'queued';
    },
  };
  return {data,deps,get sends(){return sends}};
}
const env={OWNER_EMAIL:'owner@example.test'};
test('saving a paid grant verifies the displayed plan and sends only to the verified Auth email', async () => {
  const f=fixture();
  const res=await handleAdminStudentPlan(req(),env,f.deps);
  assert.deepEqual(await res.json(),{ok:true,user:{uid,plan:'plus',billingCycle:'monthly',planExpiresAtMs:expires},email:'queued'});
  assert.equal(getSubscriptionPlan(f.data.get('publicProfiles/'+uid),now),'plus');
  assert.equal(f.sends,1);
  await handleAdminStudentPlan(req(),env,f.deps);
  assert.equal(f.sends,1);
});
test('unsigned, ordinary admin, incomplete 2FA, cross-origin and preview requests do not mutate or send', async () => {
  const f=fixture();
  for(const [request,status,override] of [
    [req(grant,origin,'unknown'),401,{}],
    [req(grant,origin,'admin'),403,{}],
    [req(),403,{verifiedSession:async()=>false}],
    [req(grant,'https://preview.scholario.pages.dev'),403,{}],
    [req(grant,origin,'root','https://elsewhere.example'),403,{}],
  ]) assert.equal((await handleAdminStudentPlan(request,env,{...f.deps,...override})).status,status);
  assert.equal(f.data.get('users/'+uid).plan,'free');
  assert.equal(f.sends,0);
});
test('stale plan selection and invalid expiry fail without an email', async () => {
  const f=fixture();
  assert.equal((await handleAdminStudentPlan(req({...grant,expectedPlan:'max'}),env,f.deps)).status,409);
  assert.equal(parseStudentPlanGrant({...grant,expiresAtMs:now-10},now),null);
  assert.equal(f.sends,0);
});
test('email failure is reported separately from the verified saved grant', async () => {
  const f=fixture();
  const response=await handleAdminStudentPlan(req(),env,{...f.deps,notify:async()=> 'failed'});
  assert.equal((await response.json()).email,'failed');
  assert.equal(getSubscriptionPlan(f.data.get('users/'+uid),now),'plus');
});
test('successful transport requires a provider receipt, uses a stable key, and never proves inbox delivery', async () => {
  const email={to:'student@example.test',subject:'Test fixture',text:'No external send',key:'stable-fixture'};
  const mock=async (url,init)=>{
    assert.equal(url,'https://api.resend.com/emails');
    assert.equal(init.headers['Idempotency-Key'],'stable-fixture');
    return Response.json({id:'mock-message'});
  };
  assert.equal(await sendVerifiedProductEmail({RESEND_API_KEY:'mock-key'},email,mock),'queued');
  assert.equal(await sendVerifiedProductEmail({},email,mock),'failed');
});

test('a downgrade to Free confirms the verified change once',async()=>{
  const f=fixture();
  await handleAdminStudentPlan(req(),env,f.deps);
  const change={...grant,requestId:crypto.randomUUID(),expectedPlan:'plus',plan:'free',expiresAtMs:null,billingCycle:null};
  const messages=[];
  const deps={...f.deps,notify:async (_,m)=>{messages.push(m);return 'queued'}};
  for(let i=0;i<2;i++) assert.equal((await (await handleAdminStudentPlan(req(change),env,deps)).json()).email,'queued');
  assert.equal(messages.length,1);
  assert.match(messages[0].text,/moved to Free/);
  assert.equal(getSubscriptionPlan(f.data.get('users/'+uid),now),'free');
});

test('manual grants need no student request for any paid tier or duration', async () => {
  for (const plan of ['pro', 'plus', 'max']) {
    for (const [billingCycle, days] of [['monthly', 30], ['annual', 365], ['custom', 45]]) {
      const f = fixture();
      const params = { ...grant, plan, billingCycle, expiresAtMs: now + days * 86400000 };
      const res = await handleAdminStudentPlan(req(params), env, { ...f.deps, notify: async () => 'skipped' });
      assert.equal(res.status, 200);
      assert.equal((await res.json()).user.billingCycle, billingCycle);
      assert.equal(f.data.get('users/' + uid).plan, plan);
    }
  }
});

test('plan saves use the same trusted-device credential as the regular API client', () => {
  const source = readFileSync('src/services/adminVerificationService.ts', 'utf8');
  assert.match(source, /const trustedDevice = getStoredTrustedDeviceToken\(\);/);
  assert.match(source, /trustedDevice \? \{ 'X-Trusted-Device': trustedDevice \}/);
  assert.match(source, /credentials: 'same-origin'/);
});

test('verification errors identify the admin session and do not change the student', async () => {
  const f = fixture();
  const res = await handleAdminStudentPlan(req(), env, { ...f.deps, verifiedSession: async () => false });
  assert.equal(res.status, 403);
  assert.match((await res.json()).error, /Verify your admin sign-in/);
  assert.equal(f.data.get('users/' + uid).plan, 'free');
  assert.equal(f.sends, 0);
});

test('saving Free clears stale fields on an expired paid subscription without duplicate email', async () => {
  const f = fixture();
  const expired = { plan:'max', planTier:'max', isMax:true, isPremium:true,
    maxPlanId:'max_monthly', planId:'max_monthly', maxUntil:new Date(now-1000),
    planExpiresAt:new Date(now-1000), premiumExpiresAt:new Date(now-1000),
    billingCycle:'monthly', role:'student' };
  f.data.set('users/'+uid, expired);
  f.data.set('publicProfiles/'+uid, expired);
  const change = {...grant, plan:'free', expectedPlan:'free', billingCycle:null, expiresAtMs:null};
  const response = await handleAdminStudentPlan(req(change),env,f.deps);
  assert.equal(response.status,200);
  for (const path of ['users/'+uid,'publicProfiles/'+uid]) {
    const profile=f.data.get(path);
    assert.equal(profile.plan,'free');
    assert.equal(profile.isMax,false);
    assert.equal(profile.planId,null);
    assert.equal(profile.planExpiresAt,null);
  }
  assert.equal(f.sends,0);
});

test('missing or malformed storage credentials produce distinct safe errors', async () => {
  const f=fixture();
  const {firestore, ...deps}=f.deps;
  for (const [credentials, pattern] of [
    [{}, /missing Firebase server credentials/],
    [{FIREBASE_SERVICE_ACCOUNT:'not-json-secret-fixture'}, /invalid Firebase service account JSON/],
    [{FIREBASE_SERVICE_ACCOUNT:JSON.stringify({client_email:'fake@example.test',private_key:'invalid-secret-fixture'})}, /invalid Firebase private key format/],
  ]) {
    const response=await handleAdminStudentPlan(req(),{...env,...credentials},deps);
    assert.equal(response.status,503);
    const body=await response.json();
    assert.match(body.error,pattern);
    assert.doesNotMatch(body.error,/secret-fixture/);
  }
});

test('serialized Firestore timestamps preserve millisecond expiry precision', () => {
  assert.equal(parsePlanExpiryMs({seconds:1760000000,nanoseconds:123000000}),1760000000123);
  assert.equal(parsePlanExpiryMs({_seconds:1760000000,_nanoseconds:987000000}),1760000000987);
});

test('a stale primary credential does not mask a valid project-aligned alias or split credential', () => {
  const project='test-boardly-project';
  // Format-only fixtures: no actual private key, OAuth exchange or network call.
  const key='-----BEGIN PRIVATE KEY-----\nfixture\n-----END PRIVATE KEY-----';
  const make=(id)=>JSON.stringify({project_id:id,client_email:'fixture@'+id+'.iam.gserviceaccount.com',private_key:key});
  const stale=make('different-project');
  const base={FIREBASE_PROJECT_ID:project,FIREBASE_SERVICE_ACCOUNT:stale};
  const alias=inspectServiceAccountForCustomToken({...base,GOOGLE_SERVICE_ACCOUNT_KEY:make(project)});
  assert.equal(alias.ok,true);
  assert.equal(alias.secretSource,'GOOGLE_SERVICE_ACCOUNT_KEY');
  const split=inspectServiceAccountForCustomToken({...base,GOOGLE_SERVICE_ACCOUNT_KEY:stale,
    FIREBASE_CLIENT_EMAIL:'fixture@'+project+'.iam.gserviceaccount.com',FIREBASE_PRIVATE_KEY:key});
  assert.equal(split.ok,true);
  assert.equal(split.secretSource,'FIREBASE_CLIENT_EMAIL+FIREBASE_PRIVATE_KEY');
  const wrong=inspectServiceAccountForCustomToken({...base,GOOGLE_SERVICE_ACCOUNT_KEY:stale});
  assert.equal(wrong.ok,false);
  assert.equal(wrong.code,'CUSTOM_TOKEN_PROJECT_MISMATCH');
  const preferred=inspectServiceAccountForCustomToken({...base,FIREBASE_SERVICE_ACCOUNT:make(project),GOOGLE_SERVICE_ACCOUNT_KEY:stale});
  assert.equal(preferred.ok,true);
  assert.equal(preferred.secretSource,'FIREBASE_SERVICE_ACCOUNT');
  const inconsistent=inspectServiceAccountForCustomToken({FIREBASE_PROJECT_ID:project,
    FIREBASE_SERVICE_ACCOUNT:JSON.stringify({project_id:project,client_email:'fixture@different-project.iam.gserviceaccount.com',private_key:key})});
  assert.equal(inconsistent.ok,false);
  assert.equal(inconsistent.saProjectId,'different-project');
});

test('Boardly OTP ownership permits plan email even if Firebase has not synced its flag', async () => {
  const { recordProductEmailOwnership } = await import('../functions/_utils/productEmailOwnership.ts');
  const { createHmac } = await import('node:crypto');
  const secret = 'fixture-secret';
  const hash = createHmac('sha256', secret).update('email:verified@example.test').digest('hex');
  let proof;
  const DB = {
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async run() {
          if (sql.startsWith('INSERT INTO product_email_ownership')) proof = {uid:args[0], hash:args[1]};
          return {success:true};
        },
        async first() {
          assert.match(sql, /FROM product_email_ownership/);
          return proof?.uid === args[0] && proof.hash === args[1] ? {user_id:proof.uid} : null;
        }
      };
    }
  };
  await recordProductEmailOwnership(DB, uid, hash, now);
  const unverified = async u => ({ok:true,user:{uid:u,email:'verified@example.test',emailVerified:false}});
  const f=fixture();
  const response=await handleAdminStudentPlan(req(),{...env,DB,OTP_HMAC_SECRET:secret},{...f.deps,resolveAccount:unverified});
  assert.equal((await response.json()).email,'queued');
  assert.equal(f.sends,1);

  const changedAddress=fixture();
  const changed=await handleAdminStudentPlan(req(),{...env,DB,OTP_HMAC_SECRET:secret},{
    ...changedAddress.deps, resolveAccount:async u=>({ok:true,user:{uid:u,email:'different@example.test',emailVerified:false}}),
  });
  const changedBody=await changed.json();
  assert.equal(changedBody.email,'skipped');
  assert.equal(changedBody.emailReason,'email_unverified');
  assert.equal(changedAddress.sends,0);

  const wrongSecret=fixture();
  const wrong=await handleAdminStudentPlan(req(),{...env,DB,OTP_HMAC_SECRET:'different-secret'},{...wrongSecret.deps,resolveAccount:unverified});
  assert.equal((await wrong.json()).emailReason,'email_unverified');
  assert.equal(wrongSecret.sends,0);
});
test('plan grants disclose safe skip and failure reasons without sending to unverified or disabled users', async () => {
  for (const [target, reason, status] of [
    [{ok:true,user:{uid,email:'verified@example.test',emailVerified:false}},'email_unverified','skipped'],
    [{ok:true,user:{uid,email:'verified@example.test',emailVerified:true,disabled:true}},'account_disabled','skipped'],
    [{ok:true,user:null},'account_not_found','skipped'],
    [{ok:true,user:{uid:'other_uid',email:'verified@example.test',emailVerified:true}},'account_not_found','skipped'],
    [{ok:true,user:{uid,email:'not-an-email',emailVerified:true}},'invalid_email','skipped'],
    [{ok:false,status:403,detail:'fixture-private-detail'},'account_lookup_failed','failed'],
  ]) {
    const f=fixture();
    const response=await handleAdminStudentPlan(req(),env,{...f.deps,resolveAccount:async()=>target});
    const body=await response.json();
    assert.equal(body.email,status);
    assert.equal(body.emailReason,reason);
    assert.equal(getSubscriptionPlan(f.data.get('users/'+uid),now),'plus');
    assert.equal(f.sends,0);
    assert.doesNotMatch(JSON.stringify(body), /fixture-private-detail/);
  }
});
test('email ownership records are written only on successful emailed challenge paths', () => {
  const source=readFileSync('functions/api/auth/[[path]].ts','utf8');
  assert.equal((source.match(/await recordProductEmailOwnership\(/g)||[]).length,2);
  assert.match(source,/recordProductEmailOwnership\(db, codeRow.user_id, codeRow.email_hash, nowMs\)/);
  assert.match(source,/recordProductEmailOwnership\(db, uid, activeCode.email_hash, nowMs\)/);
});

test('database transaction failure does not report a saved plan or notify a student', async () => {
  const f=fixture();
  f.deps.firestore.runTransaction = async () => { throw new Error('fixture Firestore outage'); };
  const res = await handleAdminStudentPlan(req(),env,f.deps);
  assert.equal(res.status,503);
  assert.equal((await res.json()).ok,false);
  assert.equal(f.data.get('users/'+uid).plan,'free');
  assert.equal(f.sends,0);
});

test('opening a stale Free row uses the saved tier for the next grant and list readback', async () => {
  const { withSavedPlan } = await import('../src/lib/adminPlanSnapshot.ts');
  const f = fixture();
  const row = { uid, plan:'free', role:'student', username:'fixture' };
  f.data.set('users/'+uid, {plan:'pro', proUntil:expires, billingCycle:'monthly'});
  const refreshed = withSavedPlan(row, f.data.get('users/'+uid), now);
  assert.equal(getSubscriptionPlan(refreshed, now), 'pro');
  assert.equal(refreshed.username, row.username);
  const result = await handleAdminStudentPlan(req({...grant, expectedPlan:getSubscriptionPlan(refreshed, now)}), env, f.deps);
  assert.equal(result.status, 200);
  const reopened = withSavedPlan(refreshed, f.data.get('users/'+uid), now);
  assert.equal(getSubscriptionPlan(reopened, now), 'plus');
  assert.equal(reopened.proUntil, null);
  assert.equal(f.sends, 1);
});

test('concurrent downgrade refreshes stale paid fields without replaying the grant', async () => {
  const { withSavedPlan } = await import('../src/lib/adminPlanSnapshot.ts');
  const f = fixture();
  const stale = { uid, plan:'max', planTier:'max', maxPlanId:'max_annual', maxUntil:expires, isMax:true, isPremium:true };
  const result = await handleAdminStudentPlan(req({...grant, expectedPlan:'max'}), env, f.deps);
  assert.equal(result.status, 409);
  const refreshed = withSavedPlan(stale, f.data.get('users/'+uid), now);
  assert.equal(getSubscriptionPlan(refreshed, now), 'free');
  assert.equal(refreshed.maxUntil, null);
  assert.equal(f.data.size, 1);
  assert.equal(f.sends, 0);
});

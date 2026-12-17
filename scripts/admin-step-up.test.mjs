import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleAuthApiRequest, hashVerificationCode } from '../functions/api/auth/[[path]].ts';
import { handleAdminStudentPlan } from '../functions/_utils/adminStudentPlanGrant.ts';
import { checkFirebaseAdminAccount, readStrictAdminSession } from '../functions/_utils/adminSessionStrict.ts';
import { resolveConfiguredAuthHmacSecret } from '../functions/_utils/authHmacSecret.ts';
import { buildTrustedDeviceCookieHeader, encryptTotpSecret, generateTotpCodeForStep, hashTrustedDeviceToken } from '../functions/_utils/twoFactorCrypto.ts';
import { runVerifiedAdminMutation, AdminVerificationCancelled } from '../src/lib/verifiedAdminMutation.ts';

const now = Date.parse('2026-12-17T12:00:00Z');
const authTime = Math.floor(now / 1000) - 60;
const actor = { uid: 'super-fixture', email: 'owner@example.test', superAdmin: true, emailVerified: true, authTime, iat: authTime };
const root = 'https://boardly.cfd';
const secret = 'fixture-cloudflare-hmac-binding';
const totpKey = 'fixture-totp-encryption-binding';
const cookieToken = 'f'.repeat(64);
const env = { EMAIL_VERIFICATION_SECRET: secret, TOTP_ENCRYPTION_KEY: totpKey };

function fixture() {
  const sql = new DatabaseSync(':memory:');
  const params = args => Object.fromEntries(args.map((value, i) => [String(i+1), value]));
  const db = {
    prepare(query) {
      const bind = (args) => ({ bind(...next) { return bind(next); },
        async first() { return sql.prepare(query).get(params(args)) ?? null; },
        async all() { return { results: sql.prepare(query).all(params(args)) }; },
        async run() { return { success: true, meta: { changes: Number(sql.prepare(query).run(params(args)).changes) } }; },
        rawRun() { return { success: true, meta: { changes: Number(sql.prepare(query).run(params(args)).changes) } }; },
      });
      return bind([]);
    },
    async batch(stmts) {
      sql.exec('BEGIN');
      try { const results = stmts.map(item => item.rawRun()); sql.exec('COMMIT'); return results; }
      catch (e) { sql.exec('ROLLBACK'); throw e; }
    },
  };
  async function auth(path, input, token = actor, bindings = env) {
    const request = new Request(root + '/api/auth/' + path, {
      method: input ? 'POST' : 'GET',
      headers: { 'Content-Type':'application/json', Authorization: 'Bearer fixture', Origin:root },
      body: input && JSON.stringify(input),
    });
    return handleAuthApiRequest({ request, env: { ...bindings, DB:db }, dbOverride:db,
      tokenVerifierOverride:async () => token, nowMsOverride:now });
  }
  return { db, sql, auth };
}
async function setup(f, { email = true, totp = false, knownSession = authTime - 300 } = {}) {
  await f.auth('admin-verification');
  f.sql.prepare('INSERT INTO email_verification_sessions (user_id,email_hash,email_verified,verified_auth_time,verified_at,updated_at) VALUES (?1,?2,1,?3,?4,?4)')
    .run({'1':actor.uid,'2':'fixture-hash','3':knownSession,'4':now-500});
  const seed = 'JBSWY3DPEHPK3PXP';
  f.sql.prepare('INSERT INTO user_2fa (user_id,email,totp_enabled,email_2fa_enabled,encrypted_secret,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6)')
    .run({'1':actor.uid,'2':actor.email,'3':+totp,'4':+email,'5':totp ? await encryptTotpSecret(seed,totpKey): null,'6':now-5000});
  return seed;
}
const gate = (f, headers = {}, token = actor, configured = secret) =>
  readStrictAdminSession(f.db, token, new Request(root + '/api/admin/users/student/plan', { headers }), configured, now);

test('configured email-secret alias and a valid HttpOnly cookie survive stale browser header', async () => {
  const f = fixture();
  await setup(f);
  const hash = await hashTrustedDeviceToken(cookieToken, secret);
  f.sql.prepare('INSERT INTO trusted_devices (id,user_id,token_hash,created_at,last_used_at,expires_at,revoked) VALUES (?1,?2,?3,?4,?4,?5,0)')
    .run({'1':'trusted-fixture','2':actor.uid,'3':hash,'4':now-1000,'5':now+1000});
  const headers = { 'X-Trusted-Device':'d'.repeat(64), Cookie:buildTrustedDeviceCookieHeader(cookieToken).split(';')[0] };
  assert.equal(resolveConfiguredAuthHmacSecret({ OTP_HMAC_SECRET:'  ', EMAIL_VERIFICATION_SECRET:secret }), secret);
  assert.equal((await gate(f, headers, actor, resolveConfiguredAuthHmacSecret(env))).status,'verified');
  assert.equal((await gate(f, headers, actor, '')).status,'factor_required');
  f.sql.exec('UPDATE trusted_devices SET revoked=1');
  assert.equal((await gate(f, headers)).status,'factor_required');
  f.sql.exec('UPDATE trusted_devices SET revoked=0,expires_at=1');
  assert.equal((await gate(f, headers)).status,'factor_required');
});
test('strict D1 scopes an abandoned challenge to its own authentication time', async () => {
  const f = fixture();
  await setup(f, { knownSession:authTime });
  f.sql.prepare('INSERT INTO pending_2fa_challenges (challenge_id,user_id,auth_time,expires_at,verified,created_at) VALUES (?1,?2,?3,?4,0,?5)')
    .run({'1':'old','2':actor.uid,'3':authTime-200,'4':now+1000,'5':now-1000});
  assert.equal((await gate(f)).status,'verified');
  f.sql.exec('UPDATE pending_2fa_challenges SET auth_time='+authTime);
  assert.equal((await gate(f, {}, {...actor, iat:authTime+30})).status,'factor_required');
  f.sql.exec('UPDATE email_verification_sessions SET verified_auth_time='+(-authTime));
  assert.equal((await gate(f, {}, {...actor, iat:authTime+30})).status,'revoked');
  assert.equal((await f.auth('2fa/verify',{adminStepUp:true,method:'email',code:'123456'})).status,401);
  await assert.rejects(readStrictAdminSession({prepare(){throw new Error('D1 failure');}},actor,new Request(root),secret,now),/D1 failure/);
});
test('real auth handler accepts an active email OTP, binds it to auth_time and can resume despite an expired window', async () => {
  const f = fixture();
  await setup(f);
  const before = await f.auth('admin-verification');
  assert.equal(before.status,200);
  assert.deepEqual((await before.json()).methods,['email','backup']);
  f.sql.prepare('INSERT INTO pending_2fa_challenges (challenge_id,user_id,auth_time,expires_at,verified,created_at) VALUES (?1,?2,?3,?4,0,?4)')
    .run({'1':'expired','2':actor.uid,'3':authTime,'4':now-1000});
  const records = new Map([['users/student-fixture', { role:'student',plan:'free' }]]);
  let deliveries = 0;
  const firestore = {
    getDoc: async path => records.get(path),
    setDoc: async (path, patch) => { records.set(path,{...records.get(path),...patch}); },
    runTransaction: async perform => {
      const writes = new Map();
      const result = await perform({
        getDoc: async path => records.get(path),
        setDoc: (path, value) => writes.set(path,{...records.get(path),...value}),
        createDoc: (path, value) => writes.set(path,value),
      });
      for (const [path,value] of writes) records.set(path,value);
      return result;
    },
  };
  const amendment = { plan:'max',expectedPlan:'free',billingCycle:'custom',
    expiresAtMs:now+31*86400000,requestId:'1f3187c1-1234-41c7-a328-ffb4015cd172' };
  const plan = () => handleAdminStudentPlan(new Request(root+'/api/admin/users/student-fixture/plan',{
    method:'POST',headers:{Origin:root,Authorization:'Bearer fixture','Content-Type':'application/json'},
    body:JSON.stringify(amendment),
  }),{...env,DB:f.db},{
    now,firestore,verify: async ()=>actor,
    resolveAccount: async uid => ({ok:true,user:{uid,email:'fixture@example.test',emailVerified:true}}),
    notify: async (_env,message)=>{ deliveries++;assert.equal(message.key,'admin-plan-'+amendment.requestId);return 'queued'; },
  });
  const denied = await plan();
  assert.equal(denied.status,403);
  assert.equal((await denied.json()).code,'ADMIN_VERIFICATION_REQUIRED');
  assert.equal(records.get('users/student-fixture').plan,'free');
  const code = '120041';
  const hash = await hashVerificationCode({ secret, userId:actor.uid, purpose:'login', code });
  f.sql.prepare('INSERT INTO email_verification_codes (id,user_id,email_hash,purpose,code_hash,expires_at,attempt_count,created_at,used) VALUES (?1,?2,?3,\'login\',?4,?5,0,?6,0)')
    .run({'1':'code-fixture','2':actor.uid,'3':'fixture-hash','4':hash,'5':now+60000,'6':now-1000});
  assert.equal((await f.auth('2fa/verify',{adminStepUp:true,method:'email',code:'111111'})).status,400);
  assert.equal((await gate(f)).status,'factor_required');
  const verified = await f.auth('2fa/verify',{adminStepUp:true,method:'email',code});
  assert.equal(verified.status,200, await verified.clone().text());
  assert.equal((await verified.json()).verified,true);
  assert.equal((await gate(f, {}, {...actor, iat:authTime+30})).status,'verified');
  assert.equal(f.sql.prepare('SELECT verified_auth_time AS t FROM email_verification_sessions').get().t,authTime);
  assert.equal(f.sql.prepare('SELECT used FROM email_verification_codes').get().used,1);
  for (let attempt=0;attempt<2;attempt++) {
    const saved = await plan();
    assert.deepEqual(await saved.json(),{ok:true,user:{uid:'student-fixture',plan:'max',
      billingCycle:'custom',planExpiresAtMs:amendment.expiresAtMs},email:'queued'});
  }
  assert.equal(records.get('users/student-fixture').plan,'max');
  assert.equal(records.get('publicProfiles/student-fixture').plan,'max');
  assert.equal(deliveries,1);

});
test('authenticator works, and regular admin or an inactive factor cannot complete step-up', async () => {
  const f = fixture();
  const seed = await setup(f,{email:false,totp:true});
  assert.equal((await f.auth('admin-verification',undefined,{...actor,superAdmin:false,admin:true})).status,403);
  assert.equal((await f.auth('send-code',{adminStepUp:true,purpose:'login'})).status,400);
  const code = await generateTotpCodeForStep(seed,Math.floor(now/30000));
  assert.equal((await f.auth('2fa/verify',{adminStepUp:true,method:'email',code})).status,400);
  const verified = await f.auth('2fa/verify',{adminStepUp:true,method:'totp',code});
  assert.equal(verified.status,200,await verified.clone().text());
  assert.equal((await gate(f)).status,'verified');
});
test('missing Cloudflare OTP binding still allows real in-app OTP, not remembered-device shortcuts', async () => {
  const f = fixture();
  await setup(f);
  const noOtpBinding = { TOTP_ENCRYPTION_KEY:totpKey };
  const status = await f.auth('admin-verification',undefined,actor,noOtpBinding);
  assert.equal(status.status,200);
  assert.equal((await status.json()).verified,false);
  const legacy = 'boardly-default-otp-hmac-secret-v1-do-not-expose';
  const code = '135012';
  const hash = await hashVerificationCode({ secret:legacy, userId:actor.uid, purpose:'login', code });
  f.sql.prepare('INSERT INTO email_verification_codes (id,user_id,email_hash,purpose,code_hash,expires_at,attempt_count,created_at,used) VALUES (?1,?2,?3,\'login\',?4,?5,0,?6,0)')
    .run({'1':'code-fixture','2':actor.uid,'3':'fixture-hash','4':hash,'5':now+60000,'6':now-1000});
  const legacyRoute = await f.auth('verify-code',{purpose:'login',code},actor,noOtpBinding);
  assert.equal(legacyRoute.status,403);
  const verified = await f.auth('2fa/verify',{adminStepUp:true,method:'email',code},actor,noOtpBinding);
  assert.equal(verified.status,200,await verified.clone().text());
  assert.equal((await gate(f, {}, actor, '')).status,'verified');
});
test('Firebase account disablement and refresh-token revocation deny privileged writes', async () => {
  const lookup = values => async () => ({ok:true,user:{uid:actor.uid,disabled:false,...values}});
  assert.equal(await checkFirebaseAdminAccount({},actor,lookup({validSinceSec:authTime})),'active');
  assert.equal(await checkFirebaseAdminAccount({},actor,lookup({validSinceSec:authTime+1})),'revoked');
  assert.equal(await checkFirebaseAdminAccount({},actor,lookup({disabled:true})),'revoked');
  assert.equal(await checkFirebaseAdminAccount({},actor,async()=>({ok:false,status:503})),'unavailable');
});
test('expired token refresh and verified replay preserve the exact custom expiry and idempotency key', async () => {
  const payload = { plan:'max', billingCycle:'custom', expiresAtMs:now+120000, requestId:'stable-custom-request' };
  const calls = [];
  const responses = [[401,'INVALID_TOKEN'],[403,'ADMIN_VERIFICATION_REQUIRED'],[200,null]];
  let prompts=0;
  const result = await runVerifiedAdminMutation({
    async send(refresh) { calls.push([refresh,JSON.stringify(payload)]); const [status,code]=responses.shift(); return {response:new Response(null,{status}),body:{code}}; },
    async verify() { prompts++; return true; },
  });
  assert.equal(result.response.status,200);
  assert.deepEqual(calls.map(call=>call[0]),[false,true,false]);
  assert.equal(new Set(calls.map(call=>call[1])).size,1);
  assert.equal(prompts,1);
});
test('cancellation, revocation and DB errors never retry a privileged mutation', async () => {
  for (const [status,code] of [[401,'SESSION_REVOKED'],[403,'FORBIDDEN'],[503,'DATABASE_FAILURE'],[403,'ADMIN_VERIFICATION_REQUIRED']]) {
    let calls=0,prompts=0;
    const operation = runVerifiedAdminMutation({
      async send() { calls++; return { response:new Response(null,{status}),body:{code} }; },
      async verify(){ prompts++;return false; },
    });
    if (code==='ADMIN_VERIFICATION_REQUIRED') await assert.rejects(operation,AdminVerificationCancelled);
    else assert.equal((await operation).response.status,status);
    assert.equal(calls,1);
    assert.equal(prompts,code==='ADMIN_VERIFICATION_REQUIRED'?1:0);
  }
});

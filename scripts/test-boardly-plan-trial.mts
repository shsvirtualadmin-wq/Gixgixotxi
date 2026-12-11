// Run: esbuild scripts/test-boardly-plan-trial.mts --bundle --platform=node --format=esm --outfile=/tmp/boardly-plan-trial-tests.mjs
// node --test /tmp/boardly-plan-trial-tests.mjs
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { determineRegisteredTrialEligibility } from '../functions/_utils/planTrialEligibility';
import { handlePlanTrial } from '../functions/api/plan-trial';
import { computeGuestTokenSha256Hex, type RewardsD1Database } from '../functions/_utils/firestoreRestAdmin';
import { readBoardlyPlanTrial, transferBoardlyPlanTrial, withBoardlyTrialTier } from '../functions/_utils/planTrialStore';

const day = 86_400_000;
const now = Date.now();
const secret = 'test-only-boardly-trial-secret';
const token = 'guest_trialfixture.0123456789abcdefghijklmnopqrstuvwxyz';
async function fixture() {
  const sql = new DatabaseSync(':memory:');
  class Statement {
    args: Record<string, unknown> = {};
    constructor(readonly query: string) {}
    bind(...args: unknown[]) {
      this.args = Object.fromEntries(args.map((arg, i) => [String(i + 1), arg])); return this;
    }
    async first() { return sql.prepare(this.query).get(this.args as never) ?? null; }
    async all() { return { success: true, results: sql.prepare(this.query).all(this.args as never) }; }
    async run() { return { success: true, meta: sql.prepare(this.query).run(this.args as never) }; }
  }
  const DB = { prepare: (query: string) => new Statement(query), async batch(statements: Statement[]) {
    sql.exec('BEGIN');
    try {
      const rows = await Promise.all(statements.map(s => s.run()));
      sql.exec('COMMIT');
      return rows;
    } catch (e) { sql.exec('ROLLBACK'); throw e; }
  } } as unknown as RewardsD1Database;
  sql.exec(`CREATE TABLE guest_accounts (uid TEXT PRIMARY KEY, is_guest INTEGER, suspended INTEGER, is_suspended INTEGER, status TEXT, upgraded_to_uid TEXT, abandoned_at INTEGER, last_active_at INTEGER);
    CREATE TABLE guest_sessions (session_id TEXT PRIMARY KEY, token_hash TEXT, uid TEXT, expires_at INTEGER, revoked INTEGER, last_active_at INTEGER);
    INSERT INTO guest_accounts (uid,is_guest,status) VALUES ('guest_trialfixture',1,'active');`);
  sql.prepare("INSERT INTO guest_sessions (session_id,token_hash,uid,expires_at,revoked) VALUES ('session',?,'guest_trialfixture',?,0)").run(await computeGuestTokenSha256Hex(token, secret), now + day);
  return { DB, sql, OTP_HMAC_SECRET: secret, BOARDLY_TRIAL_EMAILS:'1', BOARDLY_TRIAL_EMAIL_DAILY_CAP:'1', RESEND_API_KEY:'test-only', PRACTICE_SCHEDULER_SECRET:'a'.repeat(64) };
}
function req(tier?: string, origin = 'https://boardly.cfd', url = 'https://boardly.cfd', auth = token, fields: Record<string,unknown> = {}) {
  return new Request(url + '/api/plan-trial', tier ? { method: 'POST', headers: {
    authorization: 'Bearer ' + auth, origin, 'content-type': 'application/json',
  }, body: JSON.stringify({ tier, emailReminders: true, email:'testuser@example.test', phone:'03123456789', ...fields }) } : { headers: { authorization: 'Bearer ' + auth } });
}
for (const [tier, length] of [['max',7],['pro',14],['plus',14]] as const) {
  test(`${tier} activates immediately for a guest, then ends at exactly ${length} days`, async () => {
    const env = await fixture();
    const res = await handlePlanTrial(req(tier), env, { now });
    const result = await res.json();
    assert.equal(res.status, 200, JSON.stringify(result));
    assert.equal(result.effectiveTier, tier);
    assert.equal(result.trial.expiresAt - result.trial.startedAt, length * day);
    assert.equal(env.sql.prepare('SELECT email_reminders FROM boardly_plan_trials').get()?.email_reminders, 0);
    assert.equal(await withBoardlyTrialTier(env.DB, 'guest_trialfixture', 'free', now + length * day - 1), tier);
    assert.equal(await withBoardlyTrialTier(env.DB, 'guest_trialfixture', 'free', now + length * day), 'free');
    assert.equal(await withBoardlyTrialTier(env.DB, 'guest_trialfixture', 'max', now + length * day), 'max');
    assert.equal((await handlePlanTrial(req(tier), env, { now: now + length * day })).status, 409);
  });
}
test('concurrent requests choose one plan only; retries do not extend; transfer keeps original dates', async () => {
  const env = await fixture();
  const responses = await Promise.all([handlePlanTrial(req('max'), env, { now }), handlePlanTrial(req('plus'), env, { now })]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200,409]);
  const winner = await responses.find(r => r.ok)!.json();
  const retry = await handlePlanTrial(req(winner.trial.tier), env, { now: now + day });
  assert.equal((await retry.json()).trial.expiresAt, winner.trial.expiresAt);
  await transferBoardlyPlanTrial(env.DB, 'guest_trialfixture', 'verified-uid');
  const fresh = await readBoardlyPlanTrial(env.DB, 'verified-uid');
  assert.equal(fresh?.expires_at, winner.trial.expiresAt);
  assert.equal(fresh?.started_at, winner.trial.startedAt);
  assert.equal(await withBoardlyTrialTier(env.DB, 'guest_trialfixture', 'free', now), 'free');
  assert.equal(await withBoardlyTrialTier(env.DB, 'verified-uid', 'free', now), winner.trial.tier);
});
test('invalid tier, unauthenticated start, foreign origin and preview writes do not activate', async () => {
  const env = await fixture();
  const statuses = await Promise.all([req('free'),req('max','https://external.test'),req('max','https://preview.test','https://preview.test'),
    req('max', 'https://boardly.cfd','https://boardly.cfd','guest_invalid')].map(async request =>
      (await handlePlanTrial(request, env, { now })).status));
  assert.deepEqual(statuses, [400,403,403,401]);
  assert.equal(await readBoardlyPlanTrial(env.DB, 'guest_trialfixture'), null);
});
test('paid account stays paid; verified registered account can opt in without storing plaintext email', async () => {
  const env = await fixture();
  const tokenVerifierOverride = async () => ({ uid: 'registered-trial', email: 'TestUser@example.test', emailVerified: true });
  const request = () => req('max', 'https://boardly.cfd', 'https://boardly.cfd', 'test-firebase-token');
  const paid = await handlePlanTrial(request(), env, { now, tokenVerifierOverride, baseResolverOverride: async () => 'plus' });
  assert.equal(paid.status, 409);
  assert.equal((await paid.json()).effectiveTier, 'plus');
  assert.equal(await readBoardlyPlanTrial(env.DB, 'registered-trial'), null);
  const activated = await handlePlanTrial(request(), env, { now, tokenVerifierOverride, baseResolverOverride: async () => 'free' });
  assert.equal(activated.status, 200);
  const email = env.sql.prepare('SELECT email_reminders, email_address_hash FROM boardly_plan_trials').get();
  assert.equal(email?.email_reminders, 1);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('testuser@example.test')));
  assert.equal(email?.email_address_hash, Buffer.from(hash).toString('hex'));
});

test('registered eligibility checks authenticated owner-only reads without service credentials, and honors expired purchase history', async () => {
  const env = await fixture();
  const auth = 'test-firebase-token';
  const owner = 'regular-signed-in-student';
  const tokenVerifierOverride = async () => ({uid:owner,email:'testuser@example.test',emailVerified:true});
  const calls: string[] = [];
  let approved = false;
  const registeredFetchOverride: typeof fetch = async (input, init) => {
    const url = String(input);
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer '+auth);
    assert.ok(url.startsWith('https://firestore.googleapis.com/v1/projects/'));
    if (url.endsWith('/users/' + owner)) {
      calls.push('profile');
      return Response.json({name:'users/'+owner, fields:{plan:{stringValue:'pro'}, proUntil:{integerValue:String(now-day)}}});
    }
    const q = JSON.parse(String(init?.body)).structuredQuery;
    const collection = q.from[0].collectionId;
    assert.equal(q.where.compositeFilter, undefined);
    const ownerFilter = q.where.fieldFilter;
    assert.equal(ownerFilter.value.stringValue,owner);
    calls.push(collection + '.' + ownerFilter.field.fieldPath);
    return Response.json(approved && collection === 'paymentRequests' && ownerFilter.field.fieldPath === 'userId'
      ? [{document:{fields:{userId:{stringValue:owner},status:{stringValue:'approved'}, plan:{stringValue:'pro_monthly'}}}}] : [{readTime:'2026-12-11T09:00:00Z'}]);
  };
  const options = {now,tokenVerifierOverride,registeredFetchOverride};
  const eligible = await handlePlanTrial(req(undefined, 'https://boardly.cfd','https://boardly.cfd',auth),env,options);
  assert.equal(eligible.status,200);
  assert.equal((await eligible.json()).eligible,true);
  assert.deepEqual(calls.sort(),['paymentRequests.uid','paymentRequests.userId','planActivations.uid','profile']);
  approved = true;
  const denied = await handlePlanTrial(req('max','https://boardly.cfd','https://boardly.cfd',auth),env,options);
  assert.equal(denied.status,409);
  assert.equal((await denied.json()).reason,'previously-paid');
  assert.equal(await readBoardlyPlanTrial(env.DB,owner),null);
});

test('source lookup fails closed and active legacy D1 subscriptions do not need invented expiration', async () => {
  const env = await fixture();
  const auth = 'test-firebase-token';
  const owner = 'regular-signed-in-student';
  const tokenVerifierOverride = async () => ({uid:owner});
  const options = {now,tokenVerifierOverride,registeredFetchOverride: (async () => Response.json({}, {status:403})) as typeof fetch};
  const request = () => req('max','https://boardly.cfd','https://boardly.cfd',auth);
  assert.equal((await handlePlanTrial(request(),env,options)).status,503);
  assert.equal(await readBoardlyPlanTrial(env.DB,owner),null);
  env.sql.exec(`CREATE TABLE user_subscriptions (user_id TEXT, plan_tier TEXT, status TEXT, expires_at INTEGER); INSERT INTO user_subscriptions VALUES ('regular-signed-in-student','max','active',NULL)`);
  const fire: typeof fetch = async input => String(input).includes(':runQuery')
    ? Response.json([]) : Response.json({error:{status:'NOT_FOUND'}},{status:404});
  const res = await handlePlanTrial(request(),env,{...options,registeredFetchOverride:fire});
  assert.equal(res.status,409);
  assert.equal((await res.json()).reason,'existing-plan');
});

test('contact fields are mandatory, stored nowhere, and a different verified-address submission cannot opt in', async () => {
  const env = await fixture();
  const guest = (fields: Record<string,unknown>) => req('plus','https://boardly.cfd','https://boardly.cfd',token,fields);
  for (const [fields, field] of [[{email:undefined},'email'],[{email:'someone@@example..test'},'email'],[{phone:undefined},'phone'],[{phone:'not a number'},'phone']] as const) {
    const response = await handlePlanTrial(guest(fields),env,{now});
    assert.equal(response.status,400);
    assert.equal((await response.json()).field,field);
  }
  const result = await handlePlanTrial(guest({phone:'+92 (312) 345-6789'}),env,{now});
  assert.equal(result.status,200);
  const registered = req('plus','https://boardly.cfd','https://boardly.cfd','test-firebase-token',{email:'other@example.test',phone:'+1 202 555 0145'});
  const reply = await handlePlanTrial(registered, env, {now,baseResolverOverride:async ()=>'free',
    tokenVerifierOverride:async ()=>({uid:'standard-user',email:'self@example.test',emailVerified:true})});
  assert.equal(reply.status,200);
  const data = JSON.stringify(env.sql.prepare('SELECT * FROM boardly_plan_trials').all());
  assert.ok(!/example\.test|03123456789|5550145/.test(data));
  assert.equal(env.sql.prepare("SELECT email_reminders FROM boardly_plan_trials WHERE uid='standard-user'").get()?.email_reminders,0);
});

test('guest conversion can consume the guest trial without granting it to a paid account', async () => {
  const env = await fixture();
  assert.equal((await handlePlanTrial(req('max'),env,{now})).status,200);
  await transferBoardlyPlanTrial(env.DB,'guest_trialfixture','existing-paid-recipient',[],false);
  assert.equal((await readBoardlyPlanTrial(env.DB,'guest_trialfixture'))?.transferred_to_uid,'existing-paid-recipient');
  assert.equal(await readBoardlyPlanTrial(env.DB,'existing-paid-recipient'),null);
});

test('history or subscription-store failures cannot be mistaken for eligible, and return non-PII codes', async () => {
  const env = await fixture();
  const owner = 'regular-signed-in-student';
  const request = () => req('max','https://boardly.cfd','https://boardly.cfd','test-firebase-token');
  const tokenVerifierOverride = async () => ({uid:owner});
  const fake = (deny: string, status: number, rows: unknown[] = []): typeof fetch => async (input,init) => {
    if (!String(input).includes(':runQuery')) return Response.json({fields:{plan:{stringValue:'free'}}});
    const collection = JSON.parse(String(init?.body)).structuredQuery.from[0].collectionId;
    return collection === deny ? Response.json(rows,{status}) : Response.json([]);
  };
  for (const [collection, code] of [['paymentRequests','TRIAL_PAYMENT_HISTORY_UNAVAILABLE'],['planActivations','TRIAL_ACTIVATION_HISTORY_UNAVAILABLE']]) {
    const result = await handlePlanTrial(request(),env,{now,tokenVerifierOverride,registeredFetchOverride:fake(collection,403)});
    assert.equal(result.status,503);
    assert.equal((await result.json()).code,code);
  }
  const unknownOwner = [{document:{fields:{uid:{stringValue:'not-the-owner'},planTier:{stringValue:'pro'},amount_pkr:{integerValue:'100'}}}}];
  const mismatched = await handlePlanTrial(request(),env,{now,tokenVerifierOverride,registeredFetchOverride:fake('planActivations',200,unknownOwner)});
  assert.equal(mismatched.status,503);
  assert.equal((await mismatched.json()).code,'TRIAL_ACTIVATION_HISTORY_UNAVAILABLE');
  env.sql.exec('CREATE TABLE user_subscriptions (unsupported_identity TEXT)');
  const unresolvedStore = await handlePlanTrial(request(),env,{now,tokenVerifierOverride,registeredFetchOverride:fake('',200)});
  assert.equal(unresolvedStore.status,503);
  assert.equal((await unresolvedStore.json()).code,'TRIAL_PLAN_STORE_UNAVAILABLE');
  assert.equal(await readBoardlyPlanTrial(env.DB,owner),null);
});

test('stale Firestore examiner/admin fields do not create trial-blocking role entitlement', () => {
  const sources = {profile:{role:'captain',isAdmin:true,isExaminer:true,captainStatus:'approved',isPremium:true,plan:'pro',premiumSource:'captain_grant'},
    lock:null,subscriptions:[],requests:[],activations:[]};
  const uid = 'verified-regular-account';
  assert.equal(determineRegisteredTrialEligibility(sources,uid,now).tier,'free');
  assert.equal(determineRegisteredTrialEligibility(sources,uid,now,true).tier,'pro');
  const real = determineRegisteredTrialEligibility({...sources, profile:{...sources.profile,plan:'max',premiumSource:'kobans',maxUntil:now+day}},uid,now);
  assert.equal(real.tier,'max');
  assert.equal(real.expiresAt,now+day);
  const withOldSource = determineRegisteredTrialEligibility({...sources, profile:{...sources.profile,plan:'max',maxUntil:now+day}},uid,now);
  assert.equal(withOldSource.tier,'max');
  assert.equal(withOldSource.expiresAt,now+day);
});

test('confirmation uses the verified sign-in address, once, without requiring scheduler permissions', async () => {
  const env = { ...await fixture(), BOARDLY_TRIAL_CONFIRMATION_EMAILS: '1', BOARDLY_TRIAL_EMAILS: '0' };
  const sends: Array<{ to: string; subject: string; text: string; key: string }> = [];
  const queued: Promise<void>[] = [];
  const request = () => req('plus', 'https://boardly.cfd', 'https://boardly.cfd', 'test-firebase-token', { emailReminders: false });
  const options = {
    now,
    tokenVerifierOverride: async () => ({ uid: 'confirm-user', email: 'TestUser@example.test', emailVerified: true }),
    baseResolverOverride: async () => 'free' as const,
    waitUntil: (promise: Promise<void>) => { queued.push(promise); },
    sendConfirmation: async (_env: unknown, message: typeof sends[number]) => { sends.push(message); return 'queued' as const; },
  };
  const responses = await Promise.all([handlePlanTrial(request(),env,options), handlePlanTrial(request(),env,options)]);
  assert.deepEqual(responses.map(r => r.status), [200, 200]);
  await Promise.all(queued);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].to, 'testuser@example.test');
  assert.equal(sends[0].subject, 'Your Boardly Plus trial is active');
  assert.match(sends[0].text, /PKT.*won’t be charged/);
  assert.match(sends[0].key, /^boardly-trial-start-[0-9a-f]{64}-\d+$/);
  assert.equal(env.sql.prepare("SELECT email_address_hash FROM boardly_plan_trials WHERE uid='confirm-user'").get()?.email_address_hash, null);
});

test('no confirmation for guests, edited addresses, unverified users, or flag off', async () => {
  for (const mode of ['guest','changed','unverified','off']) {
    const env = { ...await fixture(), BOARDLY_TRIAL_CONFIRMATION_EMAILS: mode === 'off' ? '0' : '1' };
    let sends = 0;
    const request = req('plus','https://boardly.cfd','https://boardly.cfd', mode === 'guest' ? token : 'test-firebase-token',
      mode === 'changed' ? { email: 'another@example.test' } : {});
    const result = await handlePlanTrial(request, env, {
      now, baseResolverOverride: async () => 'free',
      tokenVerifierOverride: async () => ({ uid: 'confirm-user', email: 'testuser@example.test', emailVerified: mode !== 'unverified' }),
      sendConfirmation: async () => { sends++; return 'failed'; },
    });
    assert.equal(result.status, 200);
    assert.equal(sends, 0, mode);
  }
});

async function contactFixture() {
  const env = await fixture();
  const { readFileSync } = await import('node:fs');
  env.sql.exec(readFileSync('cloudflare/migrations/0022_verified_trial_contacts.sql', 'utf8'));
  return { ...env, BOARDLY_TRIAL_VERIFIED_CONTACTS: '1', BOARDLY_TRIAL_CONTACT_KEY: 'e'.repeat(64) };
}

function verifiedRequest(uid: string, email: string, phone: string, time = now, fields = {}) {
  return {
    request: req('plus', 'https://boardly.cfd', 'https://boardly.cfd', 'test-token', { email, phone, ...fields }),
    options: { now: time, tokenVerifierOverride: async () => ({
      uid, email, emailVerified: true, verifiedPhone: phone.startsWith('03') ? '+92' + phone.slice(1) : phone,
    }), baseResolverOverride: async () => 'free' as const },
  };
}

test('verified email aliases or duplicate phone block a second trial even after expiry', async () => {
  const env = await contactFixture();
  const first = verifiedRequest('first', 'john.doe+trial@gmail.com', '03123456789');
  assert.equal((await handlePlanTrial(first.request, env, first.options)).status, 200);
  for (const other of [
    verifiedRequest('duplicateEmail', 'johndoe@googlemail.com', '03223456789', now + 20 * day),
    verifiedRequest('duplicatePhone', 'other@example.test', '+923123456789', now + 20 * day),
  ]) {
    const r = await handlePlanTrial(other.request, env, other.options);
    assert.equal(r.status, 409);
    assert.equal((await r.json()).code, 'TRIAL_CONTACT_ALREADY_USED');
    const check = await handlePlanTrial(req(undefined,'https://boardly.cfd','https://boardly.cfd','test-token'), env, other.options);
    assert.equal(check.status, 200);
  }
  const rows = JSON.stringify(env.sql.prepare('SELECT * FROM boardly_plan_trials').all());
  assert.ok(!/gmail\.com|03123456789|923123456789/.test(rows));
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM boardly_plan_trials').get()?.n, 1);
});

test('unverified input cannot reserve another person’s email or phone', async () => {
  const env = await contactFixture();
  const signed = verifiedRequest('one', 'one@example.test', '03123456789', now, { phone: '03223456789' });
  const invalid = await handlePlanTrial(signed.request, env, signed.options);
  assert.equal(invalid.status, 403);
  assert.equal((await invalid.json()).code, 'TRIAL_CONTACT_MISMATCH');
  const missing = verifiedRequest('two', 'two@example.test', '03223456789');
  const noPhone = await handlePlanTrial(missing.request, env, { ...missing.options, tokenVerifierOverride: async () => ({
    uid: 'two', email: 'two@example.test', emailVerified: true,
  }) });
  assert.equal((await noPhone.json()).code, 'TRIAL_CONTACT_VERIFICATION_REQUIRED');
  const guest = await handlePlanTrial(req('max'), env, { now });
  assert.equal((await guest.json()).code, 'TRIAL_CONTACT_VERIFICATION_REQUIRED');
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM boardly_plan_trials').get()?.n, 0);
});

test('simultaneous claims of one contact reserve it exactly once', async () => {
  const env = await contactFixture();
  const pair = ['alpha', 'beta'].map((uid, i) => verifiedRequest(uid, 'same@example.test', i ? '03223456789' : '03123456789'));
  const results = await Promise.all(pair.map(x => handlePlanTrial(x.request, env, x.options)));
  assert.deepEqual(results.map(x => x.status).sort(), [200, 409]);
  const winner = await results.find(x => x.ok)!.json();
  const winningIdx = results.findIndex(x => x.ok);
  const retry = verifiedRequest(winningIdx ? 'beta' : 'alpha', 'same@example.test', winningIdx ? '03223456789' : '03123456789', now + day);
  const retried = await (await handlePlanTrial(retry.request, env, retry.options)).json();
  assert.equal(retried.trial.expiresAt, winner.trial.expiresAt);
});

test('missing dedicated key does not fall back to an unprotected trial', async () => {
  const env = await contactFixture();
  const attempt = verifiedRequest('one', 'one@example.test', '03123456789');
  const result = await handlePlanTrial(attempt.request, { ...env, BOARDLY_TRIAL_CONTACT_KEY: undefined }, attempt.options);
  assert.equal(result.status, 503);
  assert.equal(await readBoardlyPlanTrial(env.DB, 'one'), null);
});

async function guestReviewFixture() {
  const env = { ...await contactFixture(), BOARDLY_TRIAL_VERIFIED_CONTACTS:'0', BOARDLY_TRIAL_CONTACT_REVIEW:'1' };
  const guestB = 'guest_secondreview.0123456789abcdefghijklmnopqrstuvwxyz';
  env.sql.exec("INSERT INTO guest_accounts (uid,is_guest,status) VALUES ('guest_secondreview',1,'active')");
  env.sql.prepare("INSERT INTO guest_sessions (session_id,token_hash,uid,expires_at,revoked) VALUES ('second',?,'guest_secondreview',?,0)")
    .run(await computeGuestTokenSha256Hex(guestB,secret), now+day);
  return { env, guestB };
}

test('one of two concurrent matching guests activates; the other creates one admin case without suspending either', async () => {
  const {env,guestB} = await guestReviewFixture();
  const activate = (token: string) => handlePlanTrial(req('plus','https://boardly.cfd','https://boardly.cfd',token),env,{now});
  const results = await Promise.all([activate(token),activate(guestB)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,403]);
  const restricted = results[0].ok ? guestB : token;
  assert.equal((await (await activate(restricted)).json()).code,'TRIAL_CONTACT_VERIFICATION_REQUIRED');
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM boardly_plan_trials').get()?.n,1);
  const rows = env.sql.prepare('SELECT * FROM boardly_trial_contact_reviews').all();
  assert.equal(rows.length,1);
  assert.equal(rows[0]?.matched_email,1);
  assert.equal(rows[0]?.matched_phone,1);
  assert.equal(env.sql.prepare("SELECT COUNT(*) AS n FROM guest_accounts WHERE status='active' AND COALESCE(is_suspended,0)=0").get()?.n,2);
  assert.doesNotMatch(JSON.stringify(env.sql.prepare('SELECT * FROM boardly_plan_trials').all()),/example\.test|03123456789/);
});

test('verified owner can still start a trial after an unverified guest used their contact', async () => {
  const {env} = await guestReviewFixture();
  assert.equal((await handlePlanTrial(req('plus'),env,{now})).status,200);
  const owner = verifiedRequest('verified-owner','testuser@example.test','03123456789');
  assert.equal((await handlePlanTrial(owner.request,env,owner.options)).status,200);
  const duplicate = verifiedRequest('verified-repeat','testuser@example.test','03223456789');
  assert.equal((await handlePlanTrial(duplicate.request,env,duplicate.options)).status,409);
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM boardly_trial_contact_reviews WHERE status=\'open\'').get()?.n,3);
});

test('only Super Admin can list or resolve trial cases; decisions do not alter account access', async () => {
  const {handleTrialContactReview} = await import('../functions/api/admin/trial-contact-review');
  const {requireSuperAdmin} = await import('../functions/_utils/adminRoleGate');
  const {env,guestB} = await guestReviewFixture();
  await handlePlanTrial(req('plus'),env,{now});
  await handlePlanTrial(req('plus','https://boardly.cfd','https://boardly.cfd',guestB),env,{now});
  const gate = (uid: string, superAdmin = false): typeof requireSuperAdmin => args => requireSuperAdmin({
    ...args, tokenVerifierOverride: async () => ({uid, superAdmin, emailVerified:true}),
  });
  const url = 'https://boardly.cfd/api/admin/trial-contact-review';
  const request = (status?: string,origin='https://boardly.cfd') => new Request(url, status ? {
    method:'POST', headers:{authorization:'Bearer test',origin,'content-type':'application/json'},
    body:JSON.stringify({id:1,status}),
  } : {headers:{ authorization:'Bearer test' }});
  assert.equal((await handleTrialContactReview(request(),env,gate('student'))).status,403);
  assert.equal((await handleTrialContactReview(request('reviewed'),env,gate('student'))).status,403);
  assert.equal((await handleTrialContactReview(request('reviewed','https://other.test'),env,gate('owner',true))).status,403);
  const listed = await handleTrialContactReview(request(),env,gate('owner',true));
  assert.equal(listed.headers.get('cache-control'),'private, no-store');
  const result = await listed.json();
  assert.equal(result.cases[0].id,1);
  assert.doesNotMatch(JSON.stringify(result),/example\.test|03123456789|[a-f0-9]{64}/);
  assert.equal((await handleTrialContactReview(request('suspend'),env,gate('owner',true))).status,400);
  assert.equal((await handleTrialContactReview(request('dismissed'),env,gate('owner',true),now)).status,200);
  assert.equal((await handleTrialContactReview(request('reviewed'),env,gate('owner',true),now)).status,409);
  assert.equal(env.sql.prepare('SELECT reviewer_uid FROM boardly_trial_contact_reviews').get()?.reviewer_uid,'owner');
  assert.equal(env.sql.prepare("SELECT COUNT(*) AS n FROM guest_accounts WHERE status='active' AND COALESCE(is_suspended,0)=0").get()?.n,2);
});

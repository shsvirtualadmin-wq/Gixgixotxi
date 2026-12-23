import test from 'node:test';
import assert from 'node:assert/strict';
import { d1AuthQuotaResponse } from '../../functions/_utils/d1QuotaAvailability';
import { onRequest, ensureEmailVerificationD1Schema } from '../../functions/api/auth/[[path]]';
import { checkDisplacedBrowser } from '../../functions/api/_middleware';

const quota = new Error("Your account has exceeded D1's free tier daily row read limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC) to continue.");
function blockedDb() {
  let prepares = 0;
  let writes = 0;
  const db: any = {
    prepare() {
      prepares++;
      return { bind() { return this; }, first: async () => { throw quota; },
        run: async () => { writes++; throw quota; }, all: async () => { throw quota; } };
    },
    batch: async () => { throw quota; },
  };
  return { db, counters: () => ({ prepares,writes }) };
}
test('quota response gives explicit midnight retry without authenticating anyone', async () => {
  const resp = d1AuthQuotaResponse(Date.parse('2026-12-23T19:00:00Z'));
  assert.equal(resp.status,503);
  assert.equal(resp.headers.get('Retry-After'),'18000');
  assert.equal(resp.headers.get('Cache-Control'),'no-store');
  const data=await resp.json() as any;
  assert.equal(data.code,'D1_QUOTA_EXCEEDED');
  assert.equal(data.ok,false);
  assert.equal(data.retryAt,'2026-12-24T00:00:00.000Z');
});
test('auth schema probe never attempts migrations after quota failure',async()=>{
  const {db,counters}=blockedDb();
  await assert.rejects(ensureEmailVerificationD1Schema(db), /daily row read limit/);
  assert.equal(counters().prepares,4);
  assert.equal(counters().writes,0);
});
test('guest account endpoint reports temporary unavailability, not an unavailable username or fake session',async()=>{
  const {db,counters}=blockedDb();
  const resp=await onRequest({env:{DB:db},request:new Request('https://boardly.cfd/api/auth/guest',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'synthetic_only'})})});
  assert.equal(resp.status,503);
  const data=await resp.json() as any;
  assert.equal(data.code,'D1_QUOTA_EXCEEDED');
  assert.equal(data.guest,undefined);
  assert.equal(resp.headers.get('Set-Cookie'),null);
  assert.equal(counters().writes,0);
});
test('registered device check reports quota without granting access or signing out',async()=>{
  const {db}=blockedDb();
  let called=false;
  const resp=await checkDisplacedBrowser({request:new Request('https://boardly.cfd/api/auth/verification-status',{headers:{Authorization:'Bearer fixture'}}),env:{DB:db,SINGLE_DEVICE_SIGN_IN:'1'},next:async()=>{called=true;return new Response('not allowed')}},async()=>({uid:'student',emailVerified:true,authTime:Date.now()/1000}));
  assert.equal(resp.status,503);
  assert.equal((await resp.json() as any).code,'D1_QUOTA_EXCEEDED');
  assert.equal(called,false);
});

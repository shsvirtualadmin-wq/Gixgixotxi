// Run: node --test scripts/test-boardly-audit-regressions.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleDailyUsage } from '../cloudflare/dailyUsage.js';
import { authorizeUserDirectory, handleAdminAccessStore } from '../functions/_utils/adminAccessStore.ts';
import { roleHasPermission } from '../src/constants/permissions.ts';

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  class Statement {
    constructor(query) { this.query = query; this.args = {}; }
    bind(...args) { this.args = Object.fromEntries(args.map((a,i)=>[String(i+1),a])); return this; }
    async run() { return { success: true, meta: sqlite.prepare(this.query).run(this.args) }; }
    async all() { return { results: sqlite.prepare(this.query).all(this.args) }; }
    async first() { return sqlite.prepare(this.query).get(this.args) ?? null; }
  }
  const db = {
    prepare: sql => new Statement(sql),
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sqlite.exec('COMMIT');
        return results;
      } catch(e) {sqlite.exec('ROLLBACK');throw e;}
    }
  };
  return { db, sqlite };
}
const user = {uid:'student-1', isSuperAdmin:false};
const admin = {uid:'admin-1', isSuperAdmin:false, admin:true, superAdmin:false, email:'admin@example.test', name:'Admin'};
const owner = {uid:'owner',isSuperAdmin:true,superAdmin:true,admin:true,email:'owner@example.test',name:'Owner'};
const jsonResponse = (_req,_env,data,status=200) => Response.json(data,{status});
const errorResponse = (req,env,message,code,status) => jsonResponse(req,env,{error:message,code},status);

async function daily(db,path,body,caller=user,limit=10) {
  const request = new Request('https://boardly.cfd/api/usage/daily'+path,body === undefined ? undefined : {method:'POST',body:JSON.stringify(body)});
  try {
    return await handleDailyUsage({request,env:{},db,ctx:limit===null?{}:{resolveTrialDailyLimit:async()=>limit},
      authenticateRequest:async()=>{if(!caller)throw Object.assign(new Error('Authentication required'),{status:401});return caller;},jsonResponse,errorResponse});
  } catch(e) {return Response.json({error:e.message},{status:e.status||500});}
}
test('daily usage rejects anonymous reads, starts, recording and healthcheck cleanup',async()=>{
  const {db}=fixture();
  for(const [path,body] of [['?uid=student-1',undefined],['/start-test',{uid:user.uid}],['/record',{uid:user.uid}],['/cleanup-healthcheck',{uid:'hc_dummy_test'}]]) {
    assert.equal((await daily(db,path,body,null)).status,401);
  }
});
test('daily usage rejects cross-account requests and non-owner healthcheck overrides',async()=>{
  const {db}=fixture();
  assert.equal((await daily(db,'?uid=another',undefined)).status,403);
  assert.equal((await daily(db,'/start-test',{uid:'another'})).status,403);
  assert.equal((await daily(db,'/record',{uid:'another'})).status,403);
  assert.equal((await daily(db,'/start-test',{uid:'hc_dummy_test',healthcheck:true,isUnlimited:true})).status,403);
  assert.equal((await daily(db,'/cleanup-healthcheck',{uid:'hc_dummy_test'},admin)).status,403);
});
for (const limit of [10,30,60,120]) test(`server atomically counts and caps ${limit} daily starts regardless of client plan flags`,async()=>{
  const {db}=fixture();
  for(let n=1;n<=limit;n++) {
    const r=await daily(db,'/start-test',{uid:user.uid,planTier:'max',dailyLimit:100000,isUnlimited:true},user,limit);
    assert.equal(r.status,200);assert.equal((await r.json()).testsStarted,n);
  }
  const r=await daily(db,'/start-test',{uid:user.uid,isUnlimited:true},user,limit);
  assert.equal(r.status,429);
  const state=await (await daily(db,'',undefined,user,limit)).json();
  assert.equal(state.limit,limit);assert.equal(state.testsStarted,limit);
});
test('quota verification failing cannot start a real test, and invalid activity is rejected',async()=>{
  const {db}=fixture();
  assert.equal((await daily(db,'/start-test',{uid:user.uid,isUnlimited:true},user,null)).status,503);
  assert.equal((await daily(db,'/record',{questionsSolvedDelta:-1})).status,400);
  assert.equal((await daily(db,'/record',{questionsSolvedDelta:'Infinity'})).status,400);
});
test('owner can run and clean the isolated quota healthcheck without modifying their real account',async()=>{
  const {db,sqlite}=fixture();
  assert.equal((await daily(db,'/start-test',{uid:'hc_dummy_test',healthcheck:true},owner)).status,200);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM daily_starter_usage WHERE uid='owner'").get().n,0);
  assert.equal((await daily(db,'/cleanup-healthcheck',{uid:'hc_dummy_test'},owner)).status,200);
});
const access=(db,path,caller,body)=>handleAdminAccessStore(new Request('https://boardly.cfd/api/admin/access-'+path,body===undefined?undefined:{method:'POST',body:JSON.stringify(body)}),db,caller);
test('D1 grants persist, scope to intended user, consume once, and cannot be self-approved',async()=>{
  const {db}=fixture();
  const response=await access(db,'requests',admin,{permission:'users.view',reason:'Inspect reported account',targetId:'student-1'});
  assert.equal(response.status,200);
  const id=(await response.json()).request.id;
  assert.equal((await access(db,'requests/'+id+'/approve',admin,{duration:'once'})).status,403);
  assert.equal((await access(db,'requests/'+id+'/approve',owner,{duration:'once'})).status,200);
  assert.equal(await authorizeUserDirectory(db,admin.uid,null),false);
  assert.equal(await authorizeUserDirectory(db,admin.uid,'another'),false);
  assert.equal(await authorizeUserDirectory(db,admin.uid,'student-1'),true);
  assert.equal(await authorizeUserDirectory(db,admin.uid,'student-1'),false);
});
test('timed grants enable the directory, expire, and are hidden from unrelated admins',async()=>{
  const {db}=fixture();
  const request=(await (await access(db,'requests',admin,{permission:'users.view',reason:'Review registered directory'})).json()).request;
  assert.equal((await access(db,'requests/'+request.id+'/approve',owner,{duration:'1h'})).status,200);
  assert.equal(await authorizeUserDirectory(db,admin.uid,null),true);
  assert.equal(await authorizeUserDirectory(db,admin.uid,null,Date.now()+3600001),false);
  const unrelated={...admin,uid:'unrelated'};
  assert.deepEqual((await (await access(db,'grants',unrelated)).json()).grants,[]);
  const grants=(await (await access(db,'grants',owner)).json()).grants;
  assert.equal((await access(db,'grants/'+grants[0].id+'/revoke',owner,{})).status,200);
  assert.equal(await authorizeUserDirectory(db,admin.uid,null),false);
});
test('target-specific and invalid-expiry client grants never unlock global permissions',()=>{
  const grant={id:'g',userId:admin.uid,permission:'users.view',targetId:'student-1',duration:'1h',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+300000).toISOString()};
  assert.equal(roleHasPermission('admin','users.view',[grant]),false);
  assert.equal(roleHasPermission('admin','users.view',[grant],'student-1'),true);
  assert.equal(roleHasPermission('admin','users.view',[{...grant,expiresAt:'invalid'}],'student-1'),false);
});
test('test starts are idempotent, do not count completions, and keep their original PKT day', async t => {
  const {db}=fixture();
  const clock=t.mock.method(Date,'now',()=>Date.parse('2026-12-27T18:59:59Z'));
  const first=await (await daily(db,'/start-test',{uid:user.uid,customAttemptId:'stable-session'},user,1)).json();
  assert.equal(first.dateKey,'2026-12-27');
  assert.equal(first.testsStarted,1);
  const before=await (await daily(db,'',undefined,user,1)).json();
  assert.equal(before.practiceAttempts,0);
  const retry=await (await daily(db,'/start-test',{uid:user.uid,customAttemptId:'stable-session'},user,1)).json();
  assert.equal(retry.testsStarted,1);
  assert.equal((await daily(db,'/start-test',{uid:user.uid,customAttemptId:'another'},user,1)).status,429);
  clock.mock.mockImplementation(()=>Date.parse('2026-12-27T19:00:01Z'));
  const after=await (await daily(db,'/start-test',{uid:user.uid,customAttemptId:'stable-session'},user,1)).json();
  assert.equal(after.dateKey,'2026-12-27');
  assert.equal((await (await daily(db,'',undefined,user,1)).json()).testsStarted,0);
  const completion={uid:user.uid,attemptId:'stable-session',practiceAttemptsDelta:1,questionsSolvedDelta:0};
  await daily(db,'/record',completion,user,1);
  await daily(db,'/record',completion,user,1);
  const completed=await (await daily(db,'',undefined,user,1)).json();
  assert.equal(completed.practiceAttempts,1);
  assert.equal(completed.questionsSolved,0);
  assert.equal(completed.testsStarted,0);
  assert.equal((await daily(db,'/start-test',{uid:user.uid,customAttemptId:'new-day'},user,1)).status,200);
});

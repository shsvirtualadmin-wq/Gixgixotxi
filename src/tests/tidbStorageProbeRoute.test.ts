import test from 'node:test';
import assert from 'node:assert/strict';
import {handleTidbStorageProbe} from '../../functions/api/admin/tidb-storage-probe';
const env:any={DB:{},MCQ_TIDB_PREFLIGHT:'1',MCQ_TIDB_ENABLED:'0',OWNER_EMAIL:'fixture@example.invalid'};
const url='https://boardly.cfd/api/admin/tidb-storage-probe';
const req=(token='fixture',origin='https://boardly.cfd',method='POST')=>new Request(url,{method,headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{})}});
function fixture(role:'student'|'superadmin'='superadmin',session='verified',active='active'){
 let probes=0;
 const deps:any={
  verify:async()=>({uid:'synthetic',email:'other@example.invalid',emailVerified:true,superAdmin:role==='superadmin',authTime:1000}),
  strict:async()=>({status:session}), parse:()=>({}), account:async()=>active,
  probe:async()=>{probes++;return true;}
 };
 return {deps,probes:()=>probes};
}
test('only verified superadmin current session can run fixed probe',async()=>{
 const positive=fixture(); const result=await handleTidbStorageProbe(req(),env,positive.deps);
 assert.equal(result.status,200);assert.equal(positive.probes(),1);
 assert.deepEqual(await result.json(),{ok:true,gate:'staging',rollbackVerified:true,empty:true});
 const activeFlag=fixture();assert.equal((await handleTidbStorageProbe(req(),{...env,MCQ_TIDB_ENABLED:'1'},activeFlag.deps)).status,503);assert.equal(activeFlag.probes(),0);
 for(const [role,session,account,status] of [['student','verified','active',403],['superadmin','factor_required','active',403],['superadmin','verified','revoked',403],['superadmin','verified','unavailable',503]] as const){
  const f=fixture(role,session,account);assert.equal((await handleTidbStorageProbe(req(),env,f.deps)).status,status);assert.equal(f.probes(),0);
 }
});
test('unauthenticated, cross-origin and wrong method never use new database',async()=>{
 const f=fixture();
 for(const [r,status] of [[req(''),401],[req('fixture','https://evil.invalid'),403],[req('fixture','https://boardly.cfd','GET'),404]] as const){
   assert.equal((await handleTidbStorageProbe(r,env,f.deps)).status,status);
 }
 assert.equal(f.probes(),0);
});
test('missing binding or probe failure fails closed and leaks no driver detail',async()=>{
 const f=fixture();
 assert.equal((await handleTidbStorageProbe(req(),{...env,MCQ_TIDB_PREFLIGHT:undefined},f.deps)).status,503);
 f.deps.probe=async()=>{throw Error('private-connection-string');};
 const result=await handleTidbStorageProbe(req(),env,f.deps);
 assert.equal(result.status,503);assert.ok(!(await result.text()).includes('private-connection-string'));
});

test('provider failure remains fail closed',async()=>{const f=fixture();f.deps.probe=async()=>false;const r=await handleTidbStorageProbe(req(),env,f.deps);assert.equal(r.status,503);assert.equal((await r.json()).phase,'provider_preflight');});

test('fixed diagnostic reports only safe phase/status to verified admin',async()=>{
 const f=fixture(); f.deps.probe=async()=>({ok:false,phase:'reader_gate',status:'provider_http',providerHttpStatus:403});
 const r=await handleTidbStorageProbe(req(),env,f.deps);
 assert.equal(r.status,503);
 assert.deepEqual(await r.json(),{ok:false,phase:'reader_gate',status:'provider_http',providerHttpStatus:403,error:'TiDB rollback check failed. MCQ routing is unchanged.'});
});

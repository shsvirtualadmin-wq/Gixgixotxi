import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAppwriteStorageProbe} from '../../functions/api/admin/appwrite-storage-probe';
const env:any={DB:{},MCQ_APPWRITE_PREFLIGHT:'1',MCQ_APPWRITE_ENABLED:'0',OWNER_EMAIL:'fixture@example.invalid'};
const url='https://boardly.cfd/api/admin/appwrite-storage-probe';
const req=(token='fixture',origin='https://boardly.cfd',method='POST')=>new Request(url,{method,headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{})}});
function fixture(role:'student'|'superadmin'='superadmin',session='verified',active='active'){
 let probes=0;
 const deps:any={
  verify:async()=>({uid:'synthetic',email:'other@example.invalid',emailVerified:true,superAdmin:role==='superadmin',authTime:1000}),
  strict:async()=>({status:session}), parse:()=>({}), account:async()=>active,
  probe:async()=>{probes++;return {ok:true,phase:"complete",status:"passed"};}
 };
 return {deps,probes:()=>probes};
}
test('only verified superadmin current session can run fixed probe',async()=>{
 const positive=fixture(); const result=await handleAppwriteStorageProbe(req(),env,positive.deps);
 assert.equal(result.status,200);assert.equal(positive.probes(),1);
 assert.deepEqual(await result.json(),{ok:true,gate:'staging',rollbackVerified:true,empty:true});
 const activeFlag=fixture();assert.equal((await handleAppwriteStorageProbe(req(),{...env,MCQ_APPWRITE_ENABLED:'1'},activeFlag.deps)).status,503);assert.equal(activeFlag.probes(),0);
 for(const [role,session,account,status] of [['student','verified','active',403],['superadmin','factor_required','active',403],['superadmin','verified','revoked',403],['superadmin','verified','unavailable',503]] as const){
  const f=fixture(role,session,account);assert.equal((await handleAppwriteStorageProbe(req(),env,f.deps)).status,status);assert.equal(f.probes(),0);
 }
});
test('unauthenticated, cross-origin and wrong method never use new database',async()=>{
 const f=fixture();
 for(const [r,status] of [[req(''),401],[req('fixture','https://evil.invalid'),403],[req('fixture','https://boardly.cfd','GET'),404]] as const){
   assert.equal((await handleAppwriteStorageProbe(r,env,f.deps)).status,status);
 }
 assert.equal(f.probes(),0);
});
test('missing binding or probe failure fails closed and leaks no driver detail',async()=>{
 const f=fixture();
 assert.equal((await handleAppwriteStorageProbe(req(),{...env,MCQ_APPWRITE_PREFLIGHT:undefined},f.deps)).status,503);
 f.deps.probe=async()=>{throw Error('private-connection-string');};
 const result=await handleAppwriteStorageProbe(req(),env,f.deps);
 assert.equal(result.status,503);assert.ok(!(await result.text()).includes('private-connection-string'));
});

test('fixed diagnostic fields report provider phase without raw details',async()=>{const f=fixture();f.deps.probe=async()=>({ok:false,phase:'initial_count',status:'permission_denied',httpStatus:403,secret:'do-not-return'});const response=await handleAppwriteStorageProbe(req(),env,f.deps);assert.equal(response.status,503);assert.deepEqual(await response.json(),{ok:false,error:'Appwrite rollback check failed.',phase:'initial_count',status:'permission_denied',providerHttpStatus:403});});

import test from 'node:test';
import assert from 'node:assert/strict';
import {AuthHyperdriveConnection,verifyAuthHyperdriveStaging} from '../../functions/_utils/authHyperdriveConnection';
const binding={connectionString:'postgresql://fixture:never-a-real-secret@localhost/fixture'};
function fixture(fail?:string){
 const calls:string[]=[];
 const conn=new AuthHyperdriveConnection(binding,()=>({
   async connect(){calls.push('connect');if(fail==='connect')throw Error(binding.connectionString);},
   async query(sql){calls.push(sql);if(sql===fail)throw Error(binding.connectionString);return {rows:[],rowCount:0};},
   async end(){calls.push('end');},
 }));
 return {conn,calls};
}
test('transaction uses one client, commits and closes',async()=>{
 const {conn,calls}=fixture();
 assert.equal(await conn.transaction(async tx=>{await tx.query('SELECT fixture',[]);return 7;}),7);
 assert.deepEqual(calls,['connect','BEGIN',"SET LOCAL statement_timeout = '7s'",'SELECT fixture','COMMIT','end']);
});
test('transaction failure rolls back and never leaks connection string',async()=>{
 const {conn,calls}=fixture('SELECT fixture');
 await assert.rejects(conn.transaction(tx=>tx.query('SELECT fixture',[])),e=>e instanceof Error&&!e.message.includes('never-a-real-secret'));
 assert.deepEqual(calls,['connect','BEGIN',"SET LOCAL statement_timeout = '7s'",'SELECT fixture','ROLLBACK','end']);
});
test('failed connection closes without exposing credentials',async()=>{
 const {conn,calls}=fixture('connect');
 await assert.rejects(conn.query('SELECT fixture',[]),/Authentication database request failed/);
 assert.deepEqual(calls,['connect','end']);
});
test('only restricted staging role passes the probe',async()=>{
 for(const state of ['staging','active','verified']){
   const session:any={query:async()=>({rows:[{restricted:true,gate_write_denied:true,rls_active:true,state}],rowCount:1})};
   if(state==='staging')assert.deepEqual(await verifyAuthHyperdriveStaging(session),{connected:true,restricted:true,gate:'staging'});
   else await assert.rejects(verifyAuthHyperdriveStaging(session));
 }
 const elevated:any={query:async()=>({rows:[{restricted:false,gate_write_denied:true,rls_active:true,state:'staging'}],rowCount:1})};
 await assert.rejects(verifyAuthHyperdriveStaging(elevated));
});

test('domain rejection survives rollback without being turned into a storage outage',async()=>{
 const {conn,calls}=fixture();
 const expected=new Error('fixture domain rejection');
 await assert.rejects(conn.transaction(async()=>{throw expected;}),e=>e===expected);
 assert.deepEqual(calls,['connect','BEGIN',"SET LOCAL statement_timeout = '7s'",'ROLLBACK','end']);
});
import {runAuthStagingPermissionProbe} from '../../functions/_utils/authHyperdriveConnection';
test('probe refuses a visible fixture, wrong table count or any unexpected insertion',async()=>{
 for(const [visible,n,writeFails] of [[false,26,false],[true,26,false],[false,25,false],[false,26,true]] as const){
   let writes=0;
   const connection:any={transaction:async(fn:any)=>fn({query:async(sql:string)=>{
     if(sql.includes('FROM pg_roles'))return {rows:[{restricted:true,gate_write_denied:true,rls_active:true,state:'staging'}]};
     if(sql.includes('AS visible'))return {rows:[{visible,active_count:n}]};
     writes++; if(writeFails)throw Error('unexpected insert'); return {rows:[],rowCount:0};
   }})};
   if(visible||n!==26||writeFails)await assert.rejects(runAuthStagingPermissionProbe(connection));
   else assert.deepEqual(await runAuthStagingPermissionProbe(connection),{connected:true,restricted:true,gate:'staging',protectedTables:26,fixtureHidden:true,insertDenied:true,routing:'D1'});
   assert.equal(writes,!visible&&n===26?1:0);
 }
});

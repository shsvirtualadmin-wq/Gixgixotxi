import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';
import {UnifiedPg,distribute,pageSlices,weightedDraw,type IndexedRow} from '../functions/_utils/unifiedMcqStore';
import type {PgConnection,PgSession,Provider} from '../functions/_utils/externalMcqStore';
const dbs:PGlite[]=[];
async function create(p:Provider){
 const db=new PGlite();dbs.push(db);
 for(const f of ['0001_mcq_schema.sql','0002_external_bank_runtime.sql','0003_unified_bank.sql'])await db.exec(readFileSync('cloudflare/mcq-postgres/'+f,'utf8'));
 await db.exec("UPDATE boardly_mcq.storage_gate SET state='active',provider='"+p+"'; SET ROLE boardly_mcq_runtime;");
 const connection:PgConnection={transaction:fn=>db.transaction(tx=>fn({query:async(sql,vals=[])=>{const r=await tx.query(sql,[...vals]);return {rows:r.rows as any,rowCount:r.affectedRows??r.rows.length}}} as PgSession))};
 return {db,connection};
}
try{
const n=await create('neon'),s=await create('supabase');
const env={MCQ_UNIFIED:'1',MCQ_D1_IMPORT_DAILY_CAP:'20'};
const store=new UnifiedPg(env,{neon:n.connection,supabase:s.connection});
const uni={id:'uni_nust_net',slug:'nust-net',name:'NUST'};
const raw:IndexedRow[]=Array.from({length:100},(_,i)=>({index:i,input:{subject:'Math',topic:i%2?'Algebra':'Geometry',question:'Synthetic '+i,option_a:'A',option_b:'B',option_c:'C',option_d:'D',correct_answer:'B',explanation:i===1?'':'Synthetic explanation',difficulty:'medium'}}));
const plan=await store.reserve(uni,'test-batch-01',0,raw);assert.equal(plan.filter(p=>p==='d1').length,20);assert.equal(plan.filter(p=>p==='neon').length,40);assert.equal(plan.filter(p=>p==='supabase').length,40);
const second=await store.reserve(uni,'test-batch-02',0,raw);assert.equal(second.filter(p=>p==='d1').length,0);assert.equal(second.filter(p=>p==='neon').length,50);assert.equal(second.filter(p=>p==='supabase').length,50);
assert.deepEqual(await store.reserve(uni,'test-batch-01',0,raw),plan);
await assert.rejects(store.reserve(uni,'test-batch-01',0,[{...raw[0],input:{...raw[0].input,question:'Changed'}}]),/Import changed/);
await store.importRows('neon',uni,'test-batch-01',raw.filter((_,i)=>plan[i]==='neon'));await store.importRows('supabase',uni,'test-batch-01',raw.filter((_,i)=>plan[i]==='supabase'));
await store.importRows('neon',uni,'test-batch-01',raw.filter((_,i)=>plan[i]==='neon'));assert.deepEqual((await store.counts({universityId:uni.id})).map(r=>r.total),[40,40]);
const summary=await store.summary(true);assert.equal(summary.complete,true);assert.equal(summary.groups.reduce((n,g)=>n+g.question_count,0),80);assert.equal(summary.groups.reduce((n,g)=>n+g.missing_count,0),1);
const filtered=await store.counts({universityId:uni.id,subject:'math',topic:'Algebra'});assert.equal(filtered.reduce((n,r)=>n+r.total,0),40);
const a=await store.rows('neon',{universityId:uni.id},12,0,true);assert.equal(a.length,12);assert.equal(new Set(a.map(x=>x.id)).size,12);assert.ok(a.every(r=>r.university_id===uni.id));
assert.equal((await store.byIds([a[0].id]))[0].correct_answer,'B');
const edit=await store.edit(a[0].id,uni,{...a[0],question:'Updated fixture'});assert.equal(edit.question,'Updated fixture');assert.equal(edit.id,a[0].id);
await store.deleteIds([a[0].id]);assert.equal((await store.counts({universityId:uni.id}))[0].total,39);
assert.deepEqual(pageSlices([40,40,20],12,35),[{offset:35,limit:5},{offset:0,limit:7},{offset:0,limit:0}]);
assert.equal(weightedDraw([40,40,20],12).reduce((a,b)=>a+b,0),12);
console.log('PASS: 100-row split 20/40/40, cap 0/50/50, durable retry plan/no duplicates, combined exact counts, topics, missing explanations, mixed sampling, preserved IDs, edits/deletes.');
}finally{for(const db of dbs)await db.close()}

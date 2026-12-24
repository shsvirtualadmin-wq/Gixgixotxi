import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {PGlite} from '@electric-sql/pglite';
import {UnifiedPg,distribute,allocateExtra,monthlyAllocationCap,EXTRA_LIFETIME_CAP,type IndexedRow} from '../functions/_utils/unifiedMcqStore';
import {TursoMcqStore,type TursoConnection,type TursoSession} from '../functions/_utils/tursoMcqStore';
import type {PgConnection,PgSession,Provider} from '../functions/_utils/externalMcqStore';
const sqlite=new DatabaseSync(':memory:');
sqlite.exec(readFileSync('cloudflare/mcq-turso/0001_unified_mcqs.sql','utf8'));
const tx:TursoConnection={transaction:async(write,fn)=>{
 sqlite.exec(write?'BEGIN IMMEDIATE':'BEGIN');
 try{const session:TursoSession={query:async(sql,args=[])=>{const s=sqlite.prepare(sql);if(/^SELECT/i.test(sql))return {rows:s.all(...args),rowCount:0};return {rows:[],rowCount:Number(s.run(...args).changes)}}};const value=await fn(session);sqlite.exec('COMMIT');return value}catch(e){sqlite.exec('ROLLBACK');throw e}
}};
const turso=new TursoMcqStore(tx);
await assert.rejects(turso.groups(),/awaiting activation/);
assert.throws(()=>sqlite.exec("INSERT INTO mcq_banks(canonical_university_id,university_slug,name) VALUES('dummy','dummy','dummy')"),/storage is staging/);
sqlite.exec("UPDATE storage_gate SET state='active' WHERE singleton=1");
const dbs:PGlite[]=[];
async function pg(p:Provider|'aiven'){const db=new PGlite();dbs.push(db);for(const f of ['0001_mcq_schema.sql',p==='aiven'?'0002_aiven_runtime.sql':'0002_external_bank_runtime.sql','0003_unified_bank.sql'])await db.exec(readFileSync('cloudflare/mcq-postgres/'+f,'utf8'));await db.exec("UPDATE boardly_mcq.storage_gate SET state='active',provider='"+p+"'; SET ROLE boardly_mcq_runtime;");
return {transaction:fn=>db.transaction(tx=>fn({query:async(sql,vals=[])=>{const r=await tx.query(sql,[...vals]);return {rows:r.rows as any,rowCount:r.affectedRows??r.rows.length}}} as PgSession))} as PgConnection}
try{
const n=await pg('neon'),s=await pg('supabase');
const base={MCQ_UNIFIED:'1',MCQ_D1_IMPORT_DAILY_CAP:'1000'};
const old=new UnifiedPg(base,{neon:n,supabase:s});
const store=new UnifiedPg({...base,MCQ_TURSO_ENABLED:'1'},{neon:n,supabase:s},tx);
const uni={id:'uni_nust_net',slug:'nust-net',name:'NUST'};
const raw:IndexedRow[]=Array.from({length:100},(_,i)=>({index:i,input:{subject:'Math',topic:'Algebra',question:'Synthetic '+i,option_a:'A',option_b:'B',option_c:'C',option_d:'D',correct_answer:'B',explanation:i%3?'Explain':'',difficulty:'medium'}}));
const before=await old.reserve(uni,'older-batch-01',0,raw);
assert.deepEqual(await store.reserve(uni,'older-batch-01',0,raw),before,'old manifests do not reassign');
const plan=await store.reserve(uni,'fourth-batch-01',0,raw);
const counts=Object.fromEntries(['d1','neon','supabase','turso'].map(p=>[p,plan.filter(d=>d===p).length]));assert.deepEqual(counts,{d1:20,neon:20,supabase:20,turso:40});
const cap0=distribute(raw.map(r=>r.index),0,true);assert.deepEqual(Object.fromEntries(['d1','neon','supabase','turso'].map(p=>[p,cap0.filter(d=>d===p).length])),{d1:0,neon:30,supabase:30,turso:40});
for(const p of ['neon','supabase','turso'] as const)await store.importRows(p,uni,'fourth-batch-01',raw.filter((_,i)=>plan[i]===p));
await store.importRows('turso',uni,'fourth-batch-01',raw.filter((_,i)=>plan[i]==='turso'));
assert.deepEqual((await store.counts({universityId:uni.id})).map(r=>r.total),[20,20,40]);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM mcq_questions').get()?.n,40);
assert.equal(sqlite.prepare('SELECT SUM(question_count) AS n FROM mcq_topics').get()?.n,40);
assert.equal((await store.summary(true)).groups.reduce((a,b)=>a+b.question_count,0),80);
const q=(await store.rows('turso',{universityId:uni.id},12,0,true))[0];assert.equal(q.university_id,uni.id);assert.match(q.id,/^ext-turso-q-/);assert.equal((await store.byIds([q.id]))[0].correct_answer,'B');
assert.equal((await store.edit(q.id,uni,{...q,question:'Changed'})).id,q.id);
const target={id:'uni_fast',name:'FAST',slug:'fast'};await store.moveIds([q.id],target);assert.equal((await store.byIds([q.id]))[0].university_id,target.id);
await store.deleteIds([q.id]);assert.equal((await store.byIds([q.id])).length,0);assert.equal(sqlite.prepare('SELECT SUM(question_count) AS n FROM mcq_topics').get()?.n,39);
await assert.rejects(old.byIds([q.id]),/Turso storage unavailable/);
const a=await pg('aiven');
const five=new UnifiedPg({...base,MCQ_TURSO_ENABLED:'1',MCQ_AIVEN_ENABLED:'1'},{neon:n,supabase:s,aiven:a},tx);
assert.deepEqual(await five.reserve(uni,'fourth-batch-01',0,raw),plan);
const plan5=await five.reserve(uni,'fifth-batch-01',0,raw);
const totals=(xs:string[])=>Object.fromEntries(['d1','neon','supabase','turso','aiven'].map(p=>[p,xs.filter(d=>d===p).length]));
assert.deepEqual(totals(plan5),{d1:20,neon:20,supabase:20,turso:20,aiven:20});
assert.deepEqual(totals(distribute(raw.map(r=>r.index),0,true,true)),{d1:0,neon:25,supabase:25,turso:25,aiven:25});
await five.importRows('aiven',uni,'fifth-batch-01',raw.filter((_,i)=>plan5[i]==='aiven'));
const aq=(await five.rows('aiven',{universityId:uni.id},1,0))[0];assert.match(aq.id,/^ext-aiven-q-/);
assert.equal((await five.byIds([aq.id]))[0].correct_answer,'B');
await five.moveIds([aq.id],target);assert.equal((await five.byIds([aq.id]))[0].university_id,target.id);
await five.deleteIds([aq.id]);assert.equal((await five.byIds([aq.id])).length,0);
await assert.rejects(store.byIds([aq.id]),/Aiven storage unavailable/);
const caps=distribute(raw.map(r=>r.index),0,true,true),split=allocateExtra(caps,raw,{convex:5,appwrite:5});
assert.equal(split.filter(p=>p==='convex').length,5);assert.equal(split.filter(p=>p==='appwrite').length,5);assert.equal(split.filter(p=>p==='d1').length,0);
assert.equal(monthlyAllocationCap('99999'),500);assert.equal(monthlyAllocationCap('0'),0);assert.equal(monthlyAllocationCap('-3'),0);assert.equal(monthlyAllocationCap('oops'),0);
const sized=raw.map(r=>r.index===1?{...r,input:{...r.input,question:'🦉'.repeat(4000)}}:r);
assert.notEqual(allocateExtra(plan5,sized,{convex:5,appwrite:5})[1],'convex');
assert.deepEqual(allocateExtra(plan5,raw,{}),plan5);
const seven=new UnifiedPg({...base,MCQ_TURSO_ENABLED:'1',MCQ_AIVEN_ENABLED:'1',MCQ_CONVEX_ENABLED:'1',MCQ_APPWRITE_ENABLED:'1'},{neon:n,supabase:s,aiven:a},tx);
await n.transaction(async db=>{
  // Synthetic aged immutable reserve manifests: lifetime caps still count even if all rows were edited/deleted later.
  for(let i=0;i<EXTRA_LIFETIME_CAP/100;i++)await db.query("INSERT INTO boardly_mcq.unified_import_chunks(batch_id,row_offset,university_id,payload_hash,destinations,created_at) VALUES($1,0,'old-test',$2,$3::jsonb,'2025-01-01T00:00:00Z')",['aged-convex-'+i,'0'.repeat(64),JSON.stringify(Array(100).fill('convex'))]);
});
const lifePlan=await seven.reserve(uni,'pilot-life-cap-01',0,raw);
assert.equal(lifePlan.filter(p=>p==='convex').length,0);
assert.equal(lifePlan.filter(p=>p==='appwrite').length,5);
assert.deepEqual(await seven.reserve(uni,'fifth-batch-01',0,raw),plan5,'five-store saved plans still immutable');
assert.deepEqual(await seven.reserve(uni,'pilot-life-cap-01',0,raw),lifePlan);
assert.throws(()=>five.validateImportPlan(lifePlan),/saved import provider is disabled/);
console.log('PASS capped extra provider allocation, oversize row fallback, aged lifetime reserves, and disabled saved-plan prevalidation.');
console.log('PASS 5-store equal split, zero D1 25% each, manifests stable, Aiven IDs and editing operations.');
console.log('PASS staging gate blocks writes, old plans unchanged, 20/20/20/40, zero D1 30/30/40, true SQLite topic rollups, all three external providers combined, stable IDs, grade/edit/move/delete.');
}finally{sqlite.close();for(const db of dbs)await db.close()}

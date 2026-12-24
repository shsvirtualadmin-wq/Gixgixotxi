import assert from 'node:assert/strict';
import {TidbMcqStore,createTidbConnection,tidbStatement,tidbPreflight,tidbPreflightDiagnostic,type TidbConnection} from '../functions/_utils/tidbMcqStore';
import {allocateExtra,distribute,providerOf} from '../functions/_utils/unifiedMcqStore';
import type {QuestionInput} from '../functions/_utils/externalMcqStore';
const host='gateway01.ap-southeast-1.prod.aws.tidbcloud.com';
const env={MCQ_TIDB_READ_URL:'mysql://fixture_read:fixture_read_value@'+host+'/boardly_mcq',MCQ_TIDB_WRITE_URL:'mysql://fixture_write:fixture_write_value@'+host+'/boardly_mcq',MCQ_TIDB_PREFLIGHT:'1'};
const input:QuestionInput={subject:'Mathematics',topic:'Functions',difficulty:'hard',question:"A question with ' quotes, a backslash \\ and π",option_a:'1',option_b:'2',option_c:'3',option_d:'4',correct_answer:'A',explanation:'Detailed working.'};
const uni={id:'nust',slug:'nust',name:'NUST'};
assert.equal(tidbStatement('SELECT ?,?',["a'b\\c",12]),"SELECT CONVERT(X'6127625c63' USING utf8mb4),12");
assert.equal(tidbStatement('SELECT ?',['']),"SELECT CONVERT(X'' USING utf8mb4)");
assert.throws(()=>tidbStatement('SELECT ?',[]));
assert.throws(()=>tidbStatement('SELECT ?',[NaN]));
let sessions=new Map<string,{scope:string;probe:boolean}>();
let next=0;
let requests=0;
const fetcher:typeof fetch=async (raw,init)=>{requests++;assert.equal(String(raw),'https://http-'+host+'/v1beta/sql');assert.equal(init?.redirect,'manual');assert.equal(init?.method,'POST');
 const h=new Headers(init?.headers), scope=atob(h.get('Authorization')!.slice(6)).startsWith('fixture_read:')?'read':'write';const sql=JSON.parse(String(init?.body)).query;let session=h.get('TiDB-Session')||'';let types:any[]=[],rows:any[]=[],rowsAffected=0;
 const response=()=>Response.json({types,rows,rowsAffected},{headers:{'TiDB-Session':session}});
 const deny=()=>Response.json({code:'1142',message:'INSERT command denied to user fixture for table stage_probe'},{status:403});
 if(sql==='BEGIN'){session='tx'+String(++next);sessions.set(session,{scope,probe:false});return response()}
 const tx=sessions.get(session);assert(tx&&tx.scope===scope);
 if(sql==='COMMIT'||sql==='ROLLBACK'){sessions.delete(session);return response()}
 if(sql.includes('SELECT state')){types=[{name:'state',type:'VARCHAR'},{name:'revision',type:'BIGINT'}];rows=[['staging','0']];return response()}
 if(sql.startsWith('INSERT INTO boardly_mcq.stage_probe')){if(scope==='read')return deny();tx.probe=true;rowsAffected=1;return response()}
 if(sql.startsWith('UPDATE boardly_mcq.control'))return deny();
 if(sql.startsWith('SELECT COUNT(*) AS n FROM boardly_mcq.stage_probe')){types=[{name:'n',type:'BIGINT'}];rows=[[tx.probe?'1':'0']];return response()}
 throw Error('Unknown synthetic query '+sql)
};
assert.equal(await tidbPreflight(env,createTidbConnection(env,fetcher)),true);
assert.equal(sessions.size,0);assert(requests>10);
assert.deepEqual(await tidbPreflightDiagnostic({...env,MCQ_TIDB_PREFLIGHT:'0'}),{ok:false,phase:'configuration',status:'gate_closed'});
assert.deepEqual(await tidbPreflightDiagnostic({MCQ_TIDB_PREFLIGHT:'1'}),{ok:false,phase:'configuration',status:'missing_config'});
const bad:TidbConnection={async transaction(){throw new TypeError('private URL must not be disclosed')}};
assert.deepEqual(await tidbPreflightDiagnostic(env,bad),{ok:false,phase:'reader_gate',status:'transport_error'});

await assert.rejects(createTidbConnection({...env,MCQ_TIDB_READ_URL:env.MCQ_TIDB_WRITE_URL},fetcher).transaction(false,async()=>0));
let redirected=0;
await assert.rejects(createTidbConnection(env,async()=>{redirected++;return new Response(null,{status:302,headers:{Location:'https://other.invalid'}})}).transaction(false,async()=>0));
assert.equal(redirected,1);
await assert.rejects(createTidbConnection({...env,MCQ_TIDB_READ_URL:'mysql://a:b@example.invalid/boardly_mcq'},fetcher).transaction(false,async()=>0));
const columns='id,university_id,university_slug,import_batch_id,subject,topic,question,option_a,option_b,option_c,option_d,correct_answer,explanation,difficulty,created_at'.split(',');
type R=Record<string,any>;let rows=new Map<string,R>(),groups=new Map<string,R>(),staging=true;
const groupKey=(r:R)=>JSON.stringify([r.university_id,r.subject,r.topic,r.difficulty]);
const conn:TidbConnection={async transaction(write,fn){let copy=new Map([...rows].map(([k,v])=>[k,{...v}])),rollup=new Map([...groups].map(([k,v])=>[k,{...v}]));
 const db={async query(sql:string,args:(string|number)[]=[]):Promise<{rows:R[];affected:number}>{
  const out=(rows:R[]=[],affected=0)=>({rows,affected});
  if(sql.startsWith('SELECT state'))return out([{state:staging?'staging':'active'}]);
  if(sql.startsWith('UPDATE boardly_mcq.write_lock')){assert(write);return out([],1)}
  if(sql.startsWith('SELECT id,')&&sql.includes('WHERE id IN'))return out(args.flatMap(id=>copy.has(String(id))?[copy.get(String(id))!]:[]));
  if(sql.startsWith('INSERT INTO boardly_mcq.questions')){assert(write);for(let i=0;i<args.length;i+=columns.length){const r=Object.fromEntries(columns.map((c,n)=>[c,args[i+n]]));assert(!copy.has(r.id as string));copy.set(r.id as string,r)}return out([],args.length/columns.length)}
  if(sql.startsWith('SELECT university_id,subject,topic,difficulty,COUNT')){const keys=new Set<string>();for(let i=0;i<args.length;i+=4)keys.add(JSON.stringify(args.slice(i,i+4)));const result=new Map<string,R>();for(const q of copy.values()){const k=groupKey(q);if(!keys.has(k))continue;const g=result.get(k)??{university_id:q.university_id,subject:q.subject,topic:q.topic,difficulty:q.difficulty,question_count:0,missing_count:0,last_at:q.created_at};g.question_count++;g.missing_count+=q.explanation?0:1;result.set(k,g)}return out([...result.values()])}
  if(sql.startsWith('INSERT INTO boardly_mcq.topic_rollup')){assert(write);for(let i=0;i<args.length;i+=7){const g=Object.fromEntries(['university_id','subject','topic','difficulty','question_count','missing_count','last_at'].map((c,n)=>[c,args[i+n]]));rollup.set(groupKey(g),g)}return out([],args.length/7)}
  if(sql.startsWith('DELETE FROM boardly_mcq.topic_rollup')){assert(write);for(let i=0;i<args.length;i+=4)rollup.delete(JSON.stringify(args.slice(i,i+4)));return out()}
  if(sql.startsWith('SELECT university_id,subject,topic,difficulty,question_count'))return out([...rollup.values()]);
  if(sql.startsWith('UPDATE boardly_mcq.questions SET university_id=?,university_slug=? WHERE id IN')){assert(write);for(const id of args.slice(2)){const q=copy.get(String(id))!;q.university_id=args[0];q.university_slug=args[1]}return out([],args.length-2)}
  if(sql.startsWith('DELETE FROM boardly_mcq.questions')){assert(write);for(const id of args)copy.delete(String(id));return out([],args.length)}
  if(sql.startsWith('UPDATE boardly_mcq.questions SET')){assert(write);const id=String(args[args.length-1]);copy.set(id,{id,...Object.fromEntries(columns.slice(1).map((c,n)=>[c,args[n]]))});return out([],1)}
  throw Error('Unexpected SQL in fixture: '+sql);
 }};
 const v=await fn(db);rows=copy;groups=rollup;return v
}};
const store=new TidbMcqStore(conn);
await assert.rejects(store.importRows(uni,'fixture-batch',[{index:0,input}]),(e:any)=>e.status===503);
assert.equal(rows.size,0);staging=false;
await store.importRows(uni,'fixture-batch',[{index:0,input},{index:1,input:{...input,question:'Another question'}}]);
await store.importRows(uni,'fixture-batch',[{index:0,input},{index:1,input:{...input,question:'Another question'}}]);
assert.equal(rows.size,2);assert.equal((await store.groups())[0].question_count,2);
await assert.rejects(store.importRows(uni,'fixture-batch',[{index:0,input:{...input,question:'Changed payload'}}]),(e:any)=>e.status===409);
const ids=[...rows.keys()];assert(ids.every(id=>providerOf(id)==='tidb'));
assert.equal((await store.byIds(ids)).length,2);
await store.edit(ids[0],uni,{...input,topic:'Trigonometry',explanation:''});
assert.equal((await store.groups()).length,2);assert.equal((await store.groups()).find(g=>g.topic==='Trigonometry')?.missing_count,1);
await store.moveIds([ids[0]],{id:'fast',slug:'fast',name:'FAST'});
assert.equal((await store.groups()).find(g=>g.university_id==='fast')?.question_count,1);
await store.deleteIds(ids);assert.equal(rows.size,0);assert.equal((await store.groups()).length,0);
const raw=Array.from({length:100},(_,index)=>({index,input}));
const base=distribute(raw.map(r=>r.index),0,true,true);
const plan=allocateExtra(base,raw,{convex:5,appwrite:5,tidb:5});
assert.equal(plan.filter(x=>x==='tidb').length,5);assert.equal(plan.filter(x=>x==='convex').length,5);assert.equal(plan.filter(x=>x==='appwrite').length,5);
assert.equal(allocateExtra(base,raw,{tidb:0}).filter(x=>x==='tidb').length,0);
console.log('TiDB staging, rollback, strict endpoint, safe literals, import retries, edit/move/delete rollups and allocation passed.');

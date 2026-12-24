import assert from 'node:assert/strict';
import {AppwriteMcqStore,createAppwriteConnection,appwritePreflight,appwriteOwnerPreflight,appwriteOwnerDiagnostic} from '../functions/_utils/appwriteMcqStore';
import {McqError} from '../functions/_utils/externalMcqStore';
import type {QuestionInput} from '../functions/_utils/externalMcqStore';
type Row=Record<string,any>;
const records=new Map<string,Row>();
const transactions=new Map<string,{status:string;operations:Row[]}>();
let seq=0,calls=0,commits=0,failCommit=false,truncateGroups=false;
const env={MCQ_APPWRITE_ENDPOINT:'https://sgp.cloud.appwrite.io/v1',MCQ_APPWRITE_PROJECT_ID:'boardly-test',MCQ_APPWRITE_READ_KEY:'fake_reader_only',MCQ_APPWRITE_WRITE_KEY:'fake_scoped_writer',MCQ_APPWRITE_ENABLED:'1'};
const ok=(x:unknown)=>Response.json(x);
const fail=(code:number,type:string)=>Response.json({type},{status:code});
const fetcher:typeof fetch=async function(this:unknown,input,init){
 assert.equal(this,undefined,'worker-native fetch must have no AppwriteRest receiver');
 calls++;const url=new URL(String(input));
 assert.equal(url.origin,'https://sgp.cloud.appwrite.io');
 assert.equal(init?.redirect,'manual');assert.equal(new Headers(init?.headers).get('cache-control'),'no-store');
 const h=new Headers(init?.headers),key=h.get('x-appwrite-key');assert.equal(h.get('x-appwrite-project'),env.MCQ_APPWRITE_PROJECT_ID);
 const d=init?.body?JSON.parse(String(init.body)):{};const path=url.pathname;
 if(path.endsWith('/rows/query')){
  assert.equal(key,env.MCQ_APPWRITE_READ_KEY);
  assert.equal(d.total,false);assert.equal(d.ttl,0);const qs=d.queries.map((s:string)=>JSON.parse(s));
  let rows=[...records.values()];
  for(const q of qs){
   if(q.method==='equal')rows=rows.filter(r=>q.values.includes(r[q.attribute]));
   if(q.method==='contains')rows=rows.filter(r=>r[q.attribute].includes(q.values[0]));
  }
  const agg=qs.find((q:Row)=>q.method==='groupBy');
  if(agg){
   const groups=new Map<string,Row>();
   for(const r of rows){const values=agg.values.map((k:string)=>r[k]),hash=JSON.stringify(values);
    const g=groups.get(hash)||Object.assign(Object.fromEntries(agg.values.map((k:string,i:number)=>[k,values[i]])),{question_count:0,missing_count:0,last_at:r.$updatedAt});
    g.question_count++;g.missing_count+=r.missing;g.last_at=[g.last_at,r.$updatedAt].sort().at(-1);groups.set(hash,g);
   }
   rows=[...groups.values()];if(truncateGroups)rows=rows.slice(0,1);
  }else if(qs.some((q:Row)=>q.method==='count')) rows=[{question_count:rows.length}];
  const order=qs.filter((q:Row)=>['orderAsc','orderDesc'].includes(q.method));
  rows.sort((a,b)=>{for(const q of order){const n=String(a[q.attribute]).localeCompare(String(b[q.attribute]));if(n)return q.method==='orderAsc'?n:-n;}return 0;});
  if(qs.some((q:Row)=>q.method==='orderRandom'))rows.reverse();
  const skip=qs.find((q:Row)=>q.method==='offset')?.values[0]??0, take=qs.find((q:Row)=>q.method==='limit')?.values[0]??25;
  rows=rows.slice(skip,skip+take);
  return ok({rows,total:0});
 }
 if(path.endsWith('/transactions')){
  if(key!==env.MCQ_APPWRITE_WRITE_KEY)return fail(401,'general_unauthorized_scope');
  assert.equal(init?.method,'POST');const id='tx'+(++seq);transactions.set(id,{status:'pending',operations:[]});return ok({$id:id,status:'pending',operations:0});
 }
 const match=/\/transactions\/(tx\d+)(\/operations)?$/.exec(path);assert(match);assert.equal(key,env.MCQ_APPWRITE_WRITE_KEY);
 const tx=transactions.get(match[1])!;
 if(match[2]){assert.equal(init?.method,'POST');assert(d.operations.length<=100);
   for(const x of d.operations){assert.equal(x.databaseId,'boardly_mcqs');assert.equal(x.tableId,'questions');assert.match(x.rowId,/^[a-f0-9]{32}$/);if(x.action==='create')assert(x.data.correct_answer);}
   tx.operations=d.operations;return ok({$id:match[1],status:'pending',operations:tx.operations.length});
 }
 assert.equal(init?.method,'PATCH');
 if(d.rollback){tx.status='rolled_back';return ok({$id:match[1],status:tx.status});}
 assert.equal(d.commit,true);if(failCommit)return fail(409,'transaction_conflict');
 const copied=new Map(records);for(const o of tx.operations){
  const r=copied.get(o.rowId);
  if(o.action==='create'&&r)return fail(409,'row_already_exists');
  if(o.action==='update'&&!r)return fail(404,'row_not_found');
  if(o.action==='delete'){copied.delete(o.rowId);continue;}
  copied.set(o.rowId,{$id:o.rowId,$createdAt:'2026-12-24T00:00:00.000Z',$updatedAt:'2026-12-24T00:00:00.000Z',...r,...o.data});
 }
 records.clear(); for(const [id,r] of copied)records.set(id,r);
 commits++;tx.status='committed';return ok({$id:match[1],status:tx.status});
};
const stage={...env,MCQ_APPWRITE_ENABLED:'0',MCQ_APPWRITE_PREFLIGHT:'1',MCQ_APPWRITE_WRITE_KEY:undefined};
assert(await appwritePreflight(stage,fetcher));assert(await appwriteOwnerPreflight({...env,MCQ_APPWRITE_ENABLED:'0',MCQ_APPWRITE_PREFLIGHT:'1'},fetcher));assert.equal(records.size,0);assert.equal(commits,0);
assert.equal(await appwritePreflight({...stage,MCQ_APPWRITE_WRITE_KEY:env.MCQ_APPWRITE_WRITE_KEY},fetcher),false);
const ownerStage={...env,MCQ_APPWRITE_ENABLED:'0',MCQ_APPWRITE_PREFLIGHT:'1'};
assert.deepEqual(await appwriteOwnerDiagnostic(ownerStage,async()=>Response.json({secret:'private'}, {status:403})),{ok:false,phase:'initial_count',status:'permission_denied',httpStatus:403});
assert.deepEqual(await appwriteOwnerDiagnostic(ownerStage,async()=>Response.json({rows:[{count:0}]})),{ok:false,phase:'initial_count',status:'malformed_response'});
assert.deepEqual(await appwriteOwnerDiagnostic({...ownerStage,MCQ_APPWRITE_READ_KEY:undefined},fetcher),{ok:false,phase:'configuration',status:'missing_config'});
assert.deepEqual(await appwriteOwnerDiagnostic({...ownerStage,MCQ_APPWRITE_READ_KEY:'reader-key\n'},fetcher),{ok:false,phase:'configuration',status:'invalid_header'});
assert.deepEqual(await appwriteOwnerDiagnostic(ownerStage,async()=>{throw new TypeError('Illegal invocation private detail');}),{ok:false,phase:'initial_count',status:'runtime_invocation'});
assert.deepEqual(await appwriteOwnerDiagnostic(ownerStage,async()=>{throw new DOMException('private detail','TimeoutError');}),{ok:false,phase:'initial_count',status:'transport_timeout'});

assert.deepEqual(await appwriteOwnerDiagnostic(ownerStage,async()=>new Response(null,{status:302,headers:{Location:'https://external.invalid'}})),{ok:false,phase:'initial_count',status:'transport_redirect'});
const inactive=new AppwriteMcqStore(createAppwriteConnection(stage,fetcher));await assert.rejects(inactive.groups(),(e:any)=>e instanceof McqError&&e.status===503);
assert.throws(()=>createAppwriteConnection({...env,MCQ_APPWRITE_ENDPOINT:'https://cloud.appwrite.io.example.com/v1'},fetcher));
const s=new AppwriteMcqStore(createAppwriteConnection(env,fetcher)),uni={id:'nust',slug:'nust',name:'NUST'};
const q0:QuestionInput={subject:'Physics',topic:'Force',question:'What is Force?',option_a:'A1',option_b:'B2',option_c:'C3',option_d:'D4',correct_answer:'A',explanation:'Explanation',difficulty:'medium'};
const raw=[{index:1,input:q0},{index:2,input:{...q0,subject:'physics',explanation:'',question:'Other question'}}];
await s.importRows(uni,'test-batch',raw);assert.equal(records.size,2);assert.equal(commits,1);
await s.importRows(uni,'test-batch',raw);assert.equal(records.size,2);assert.equal(commits,1);
await assert.rejects(s.importRows(uni,'test-batch',[{index:1,input:{...q0,question:'Changed'}}]),(e:any)=>e.status===409);
assert.equal((await s.groups()).length,2);assert.equal((await s.groups()).reduce((v,g)=>v+g.missing_count,0),1);
assert.equal(await s.searchCount({subject:'physics',exact:false}),2);assert.equal(await s.searchCount({subject:'physics',exact:true}),1);assert.equal(await s.searchCount({search:'force?'}),1);
truncateGroups=true;await assert.rejects(s.groups(),(e:any)=>e.status===503);truncateGroups=false;
assert.equal((await s.rows({},1,1)).length,1);const all=await s.rows({universityId:'nust'},2,0,true);
assert.equal(new Set(all.map(r=>r.id)).size,2);assert(all.every(r=>/^ext-appwrite-q-[a-f0-9]{32}$/.test(r.id)));
const id=all[0].id;
assert.equal((await s.byIds([id]))[0].correct_answer,'A');
const moved={id:'giki',slug:'giki',name:'GIKI'};await s.moveIds([id],moved);assert.equal((await s.rows({universityId:'giki'},2,0)).length,1);
await s.edit(id,moved,{...q0,question:'Edited question',correct_answer:'B'});assert.equal((await s.byIds([id]))[0].correct_answer,'B');
failCommit=true;await assert.rejects(s.importRows(uni,'test-batch2',[{index:0,input:q0},{index:1,input:q0}]),(e:any)=>e.status===503);assert.equal(records.size,2);failCommit=false;
await s.deleteIds([id]);assert.equal(records.size,1);assert.equal((await s.byIds([id])).length,0);
assert.equal(await appwritePreflight(stage,fetcher),false);
await assert.rejects(s.rows({},2001,0),(e:any)=>e.status===400);await assert.rejects(s.moveIds(Array.from({length:101},(_,i)=>'ext-appwrite-q-'+i.toString(16).padStart(32,'0')),uni),(e:any)=>e.status===400);
console.log('Appwrite staged HTTPS contract fixture passed:',calls,'requests,',commits,'commits; immutable retries, rollback, grouping, exact/folded search, paging, move/edit/delete and gates.');

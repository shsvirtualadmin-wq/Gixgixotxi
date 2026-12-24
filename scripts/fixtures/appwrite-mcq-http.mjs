import assert from 'node:assert/strict';
export function createAppwriteFixture(){
const records=new Map();
const transactions=new Map();
let seq=0,calls=0,commits=0,failCommit=false,truncateGroups=false;
const env={MCQ_APPWRITE_ENDPOINT:'https://sgp.cloud.appwrite.io/v1',MCQ_APPWRITE_PROJECT_ID:'boardly-test',MCQ_APPWRITE_READ_KEY:'fake_reader_only',MCQ_APPWRITE_WRITE_KEY:'fake_scoped_writer',MCQ_APPWRITE_ENABLED:'1'};
const ok=(x)=>Response.json(x);
const fail=(code,type)=>Response.json({type},{status:code});
const fetcher=async(input,init)=>{
 calls++;const url=new URL(String(input));
 assert.equal(url.origin,'https://sgp.cloud.appwrite.io');
 assert.equal(init?.redirect,'manual');assert.equal(new Headers(init?.headers).get('cache-control'),'no-store');
 const h=new Headers(init?.headers),key=h.get('x-appwrite-key');assert.equal(h.get('x-appwrite-project'),env.MCQ_APPWRITE_PROJECT_ID);
 const d=init?.body?JSON.parse(String(init.body)):{};const path=url.pathname;
 if(path.endsWith('/rows/query')){
  assert.equal(key,env.MCQ_APPWRITE_READ_KEY);
  assert.equal(d.total,false);assert.equal(d.ttl,0);const qs=d.queries.map((s)=>JSON.parse(s));
  let rows=[...records.values()];
  for(const q of qs){
   if(q.method==='equal')rows=rows.filter(r=>q.values.includes(r[q.attribute]));
   if(q.method==='contains')rows=rows.filter(r=>r[q.attribute].includes(q.values[0]));
  }
  const agg=qs.find((q)=>q.method==='groupBy');
  if(agg){
   const groups=new Map();
   for(const r of rows){const values=agg.values.map((k)=>r[k]),hash=JSON.stringify(values);
    const g=groups.get(hash)||Object.assign(Object.fromEntries(agg.values.map((k,i)=>[k,values[i]])),{question_count:0,missing_count:0,last_at:r.$updatedAt});
    g.question_count++;g.missing_count+=r.missing;g.last_at=[g.last_at,r.$updatedAt].sort().at(-1);groups.set(hash,g);
   }
   rows=[...groups.values()];if(truncateGroups)rows=rows.slice(0,1);
  }else if(qs.some((q)=>q.method==='count')) rows=[{question_count:rows.length}];
  const order=qs.filter((q)=>['orderAsc','orderDesc'].includes(q.method));
  rows.sort((a,b)=>{for(const q of order){const n=String(a[q.attribute]).localeCompare(String(b[q.attribute]));if(n)return q.method==='orderAsc'?n:-n;}return 0;});
  if(qs.some((q)=>q.method==='orderRandom'))rows.reverse();
  const skip=qs.find((q)=>q.method==='offset')?.values[0]??0, take=qs.find((q)=>q.method==='limit')?.values[0]??25;
  rows=rows.slice(skip,skip+take);
  return ok({rows,total:0});
 }
 if(path.endsWith('/transactions')){
  if(key!==env.MCQ_APPWRITE_WRITE_KEY)return fail(401,'general_unauthorized_scope');
  assert.equal(init?.method,'POST');const id='tx'+(++seq);transactions.set(id,{status:'pending',operations:[]});return ok({$id:id,status:'pending',operations:0});
 }
 const match=/\/transactions\/(tx\d+)(\/operations)?$/.exec(path);assert(match);assert.equal(key,env.MCQ_APPWRITE_WRITE_KEY);
 const tx=transactions.get(match[1]);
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
 return {env,fetcher,records};
}

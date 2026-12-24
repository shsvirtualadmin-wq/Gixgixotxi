// Integration test runs only on an isolated in-memory PostgreSQL WASM engine.
// Install @electric-sql/pglite in a temporary QA directory, bundle with esbuild
// --external:@electric-sql/pglite --platform=node --format=esm and run from repo.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ExternalMcqStore,type PgSession,type PgConnection,type Provider,type McqKV} from '../functions/_utils/externalMcqStore';
import {handleExternalMcqRequest} from '../functions/_utils/externalMcqRoutes';
const dbs: PGlite[]=[];
async function create(provider:Provider) {
 const db=new PGlite();dbs.push(db);
 for(const f of ['0001_mcq_schema.sql','0002_external_bank_runtime.sql'])await db.exec(readFileSync('cloudflare/mcq-postgres/'+f,'utf8'));
 await db.exec('SET ROLE boardly_mcq_runtime');
 const wrap=(tx:any):PgSession=>({query:async(sql,values=[])=>{const r=await tx.query(sql,[...values]);return {rows:r.rows,rowCount:r.affectedRows||r.rows.length}}});
 const pg:PgConnection={transaction:fn=>db.transaction(tx=>fn(wrap(tx)))};
 const probe=await new ExternalMcqStore(provider,pg).probe();assert.equal(probe.state,'staging');assert.equal(probe.stagingWriteDenied,true);
 assert.equal(await db.query('SELECT count(*) n FROM boardly_mcq.banks').then(r=>Number(r.rows[0].n)),0);
 await assert.rejects(db.exec("UPDATE boardly_mcq.storage_gate SET state='active',provider='"+provider+"'"),/permission denied/);
 await db.exec("RESET ROLE; UPDATE boardly_mcq.storage_gate SET state='active',provider='"+provider+"'; SET ROLE boardly_mcq_runtime;");
 return {pg,db}
}
const cacheMap=new Map<string,string>();let cacheGets=0,cachePuts=0;
const cache:McqKV={async get(key){cacheGets++;return JSON.parse(cacheMap.get(key)||'null')},async put(key,value){cachePuts++;cacheMap.set(key,value)}};
try{
 const n=await create('neon'),s=await create('supabase');
 const now=Math.floor(Date.now()/1000);
 const token={uid:'test-admin',email:'admin@example.invalid',emailVerified:true,admin:true,authTime:now-5};
 let d1Reads=0;
 const authDb:any={prepare(sql:string){d1Reads++;return {bind(){return this},first:async()=>sql.includes('email_verification_sessions')?{email_verified:1,verified_auth_time:now}:null}}};
 const ctx={env:{MCQ_EXTERNAL_PROVIDERS:'neon,supabase',MCQ_CACHE:cache,DB:authDb},connectionOverride:{neon:n.pg,supabase:s.pg},tokenVerifierOverride:async()=>token};
 const request=async(path:string,method='GET',body?:unknown,admin=false,context=ctx)=>{
   const res=await handleExternalMcqRequest(new Request('https://boardly.cfd/api/external-mcqs'+path,{method,headers:{'Content-Type':'application/json',...(admin?{Authorization:'Bearer fixture',Origin:'https://boardly.cfd'}:{}),'CF-Connecting-IP':'192.0.2.7'},...(body===undefined?{}:{body:JSON.stringify(body)})}),context);
   return {status:res.status,data:await res.json()};
 };
 // Public directory safely verifies a staging binding without opening the gate.
 await n.db.exec("RESET ROLE; UPDATE boardly_mcq.storage_gate SET state='staging',provider=NULL; SET ROLE boardly_mcq_runtime;");
 const staged=await request('/directory');assert.equal(staged.data.providers[0].preflight,'passed');assert.equal(staged.data.providers[0].total,null);
 assert.equal((await request('/admin/banks','POST',{provider:'neon',slug:'nust-extra',name:'NUST Additional',university_slug:'nust'},true)).status,503);
 assert.equal(await n.db.query('SELECT count(*) n FROM boardly_mcq.banks').then(r=>Number(r.rows[0].n)),0);
 await n.db.exec("RESET ROLE; UPDATE boardly_mcq.storage_gate SET state='active',provider='neon'; SET ROLE boardly_mcq_runtime;");
 let r=await request('/admin/banks','POST',{provider:'neon',slug:'nust-extra',name:'NUST Additional',university_slug:'nust'});assert.equal(r.status,403);
 r=await request('/admin/banks','POST',{provider:'neon',slug:'nust-extra',name:'NUST Additional',university_slug:'nust'},true);assert.equal(r.status,201,JSON.stringify(r.data));const nid=r.data.bank.id;
 r=await request('/admin/banks','POST',{provider:'supabase',slug:'fast-extra',name:'FAST Additional',university_slug:'fast'},true);assert.equal(r.status,201,JSON.stringify(r.data));const sid=r.data.bank.id;
 const q={subject:'Math',topic:'Algebra',question:'Two plus three?',option_a:'4',option_b:'5',option_c:'6',option_d:'7',correct_answer:'B',explanation:'2 + 3 = 5',difficulty:'easy'};
 let imported=await request('/admin/banks/'+nid+'/import','POST',{batch:'fixture-123',offset:0,questions:[q,{...q,question:'Another synthetic question?',topic:'Numbers'}]},true);
 assert.equal(imported.status,201,JSON.stringify(imported.data));assert.equal(imported.data.inserted,2);
 assert.equal((await request('/admin/banks/'+nid+'/import','POST',{batch:'fixture-123',offset:0,questions:[q,{...q,question:'Another synthetic question?',topic:'Numbers'}]},true)).data.alreadyPresent,2);
 assert.equal((await request('/admin/banks/'+nid+'/import','POST',{batch:'fixture-123',offset:0,questions:[{...q,question:'Different retry'}]},true)).status,409);
 assert.equal((await request('/admin/banks/'+sid+'/import','POST',{batch:'fixture-456',offset:0,questions:[q]},true)).data.inserted,1);
 assert.equal((await request('/directory')).data.total,3);
 const before=d1Reads;
 const chapter=await request('/banks/'+nid+'/questions?subject=Math&topic=Algebra');assert.equal(chapter.status,200,JSON.stringify(chapter.data));assert.equal(chapter.data.total,1);
 const id=chapter.data.questions[0].id;assert.match(id,/^ext-neon-q-/);assert.equal(chapter.data.questions[0].correct_answer,undefined);
 assert.equal(chapter.data.questions[0].explanation,undefined);
 await request('/banks/'+nid+'/questions?subject=Math&topic=Algebra');assert.ok(cacheGets>0&&cachePuts===1);
 const grade=await request('/banks/'+nid+'/grade','POST',{answers:[{id,selected:1}]});assert.equal(grade.data.results[0].isCorrect,true);
 assert.equal((await request('/banks/'+sid+'/grade','POST',{answers:[{id,selected:1}]})).status,400);
 const random=await request('/banks/'+nid+'/questions?random=1&limit=2');assert.equal(new Set(random.data.questions.map((q:any)=>q.id)).size,2);
 assert.equal((await request('/banks/'+nid+'/topics')).data.topics.length,2);
 const report=await request('/banks/'+nid+'/report','POST',{id,reason:'question_issue',comment:'synthetic report'});assert.equal(report.status,201);
 assert.equal(d1Reads,before,'public external study must not read legacy D1');
 assert.equal((await request('/admin/banks/'+nid+'/reports','GET',undefined,true)).data.reports.length,1);
 assert.equal((await request('/admin/banks/'+nid+'/questions/'+id,'GET',undefined,true)).data.question.correct_answer,'B');
 assert.equal((await request('/admin/banks/'+nid+'/questions/'+id,'PATCH',{...q,topic:'New Topic'},true)).status,200);
 assert.equal((await request('/banks/'+nid+'/questions?subject=Math&topic=Algebra')).data.total,0,'version invalidates old KV page');
 assert.equal((await request('/banks/'+nid+'/questions?subject=Math&topic=New%20Topic')).data.total,1);
 assert.equal((await request('/admin/banks/'+nid+'/reports/'+report.data.reportId,'PATCH',{status:'resolved'},true)).status,200);
 const broken={...ctx,connectionOverride:{neon:n.pg,supabase:{transaction:async()=>{throw Error('offline')}}}};
 assert.equal((await request('/directory','GET',undefined,false,broken)).data.total,null);
 assert.equal((await request('/banks/'+sid+'/topics','GET',undefined,false,broken)).status,503);
 assert.equal((await request('/directory','GET',undefined,false,{...ctx,env:{...ctx.env,MCQ_EXTERNAL_PROVIDERS:''}})).data.enabled,false);
 assert.equal((await request('/banks/uni_legacy/questions')).status,400);
 console.log('PASS real two-provider schema + API: restricted staging, exact counts, isolated imports, idempotency, chapter/fresh reads, no answer leak, KV version, grade, reports, edit, outage, no D1 public reads');
}finally{for(const db of dbs)await db.close()}

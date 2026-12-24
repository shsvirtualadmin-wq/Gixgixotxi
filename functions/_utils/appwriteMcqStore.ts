import {McqError,parseMcq,type QuestionInput} from './externalMcqStore';
import type { D1McqRow } from '../../src/constants/d1Universities';
import type {Filter,Group,Identity,IndexedRow} from './unifiedMcqStore';

export interface AppwriteMcqEnv {
 MCQ_APPWRITE_ENABLED?:string; MCQ_APPWRITE_PREFLIGHT?:string;
 MCQ_APPWRITE_ENDPOINT?:string; MCQ_APPWRITE_PROJECT_ID?:string;
 MCQ_APPWRITE_READ_KEY?:string; MCQ_APPWRITE_WRITE_KEY?:string;
}
type Row=Record<string,unknown>;
type Fetch=typeof fetch;
type Operation={action:'create'|'update'|'delete';databaseId:string;tableId:string;rowId:string;data?:Row};
const dbId='boardly_mcqs', questionTable='questions', idPrefix='ext-appwrite-q-';
const idPattern=/^[a-f0-9]{32}$/;
const validResource=/^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/;
const q=(method:string,attribute?:string,values?:unknown[])=>JSON.stringify({method,attribute,values});
const limit=(n:number)=>q('limit',undefined,[n]);
const allColumns=['university_id','university_slug','import_batch_id','subject','topic','question','option_a','option_b','option_c','option_d','correct_answer','explanation','difficulty'];
const selected=q('select',undefined,['$id','$createdAt',...allColumns]);
const maxMutation=100; // Appwrite Free transaction limit
const serviceUnavailable=()=>new McqError(503,'Appwrite question storage temporarily unavailable. Retry the same request.');
export const appwriteEnabled=(env:AppwriteMcqEnv)=>env.MCQ_APPWRITE_ENABLED==='1';
class RestFailure extends Error {constructor(readonly status:number,readonly kind:string){super('Appwrite REST request failed.');}}
type TransportStatus='invalid_header'|'runtime_invocation'|'transport_timeout'|'transport_redirect'|'transport_type_error'|'transport_error';
class TransportFailure extends Error {constructor(readonly status:TransportStatus){super('Appwrite transport failed.');}}
function validKey(key:unknown):key is string{return typeof key==='string'&&key.length>=8&&/^[!-~]+$/.test(key);}
function transportStatus(e:unknown):TransportStatus {
 const name=e instanceof Error?e.name:'';
 const message=e instanceof Error?e.message:'';
 if(name==='AbortError'||name==='TimeoutError')return 'transport_timeout';
 if(/illegal invocation|incompatible receiver/i.test(message))return 'runtime_invocation';
 if(/header|invalid character/i.test(message))return 'invalid_header';
 if(/redirect/i.test(message))return 'transport_redirect';
 return name==='TypeError'?'transport_type_error':'transport_error';
}
function endpoint(env:AppwriteMcqEnv){
 try {
  const u=new URL(env.MCQ_APPWRITE_ENDPOINT||'');
  if(u.protocol!=='https:'||!/^([a-z0-9-]+\.)?cloud\.appwrite\.io$/.test(u.hostname)||u.port||u.username||u.password||u.search||u.hash||!['/v1','/v1/'].includes(u.pathname)||!validResource.test(env.MCQ_APPWRITE_PROJECT_ID||''))throw Error();
  return u.origin+'/v1';
 }catch{throw new McqError(503,'Appwrite private connection is not configured.');}
}
function rowPath(table=questionTable){return '/tablesdb/'+dbId+'/tables/'+table+'/rows'}
function nonempty(v:unknown){if(typeof v!=='string'||!v)throw serviceUnavailable();return v}
function count(v:unknown){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0)throw serviceUnavailable();return v}
function toRow(r:Row):D1McqRow{
 const id=nonempty(r.$id), created=nonempty(r.$createdAt);
 if(!idPattern.test(id)||!Number.isFinite(Date.parse(created)))throw serviceUnavailable();
 let parsed:QuestionInput;try{parsed=parseMcq(r)}catch{throw serviceUnavailable()}
 return {id:idPrefix+id,university_id:nonempty(r.university_id),university_slug:nonempty(r.university_slug),import_batch_id:nonempty(r.import_batch_id),created_at:new Date(created).toISOString(),...parsed};
}
function rawId(id:string){if(typeof id!=='string'||!id.startsWith(idPrefix)||!idPattern.test(id.slice(idPrefix.length)))throw new McqError(400,'Invalid Appwrite question ID.');return id.slice(idPrefix.length);}
async function hash(v:unknown){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v))))).map(x=>x.toString(16).padStart(2,'0')).join('');
}
async function labelKey(s:string){return hash(s)}
function validateIdentity(uni:Identity){
 if(!uni.id||uni.id.length>255||!uni.slug||uni.slug.length>255)throw new McqError(400,'Invalid university.');
}
async function stored(uni:Identity,input:QuestionInput){
 validateIdentity(uni); const v=parseMcq(input);
 // Hash labels, so exact and casefolded filters are stable even with a database collation
 // that otherwise ignores case/accents. Search uses documented string substring semantics.
 return {...v,university_id:uni.id,university_slug:uni.slug,
  subject_exact:await labelKey(v.subject),subject_fold:await labelKey(v.subject.toLowerCase()),
  topic_exact:await labelKey(v.topic),topic_fold:await labelKey(v.topic.toLowerCase()),
  missing:Number(!v.explanation),search_text:[v.question,v.option_a,v.option_b,v.option_c,v.option_d,v.topic].map(s=>s.toLowerCase()).join('\u001f')};
}
async function predicates(f:Filter){
 const clauses:string[]=[];const add=(key:string,value:string)=>clauses.push(q('equal',key,[value]));
 if(f.universityId)add('university_id',f.universityId);
 for(const key of ['subject','topic'] as const){const v=f[key];if(v)add(key+(f.exact?'_exact':'_fold'),await labelKey(f.exact?v:v.toLowerCase()));}
 if(f.difficulty)add('difficulty',f.difficulty.toLowerCase());
 if(f.search){if(f.search.includes('\u001f')||f.search.length>200)throw new McqError(400,'Invalid question search.');clauses.push(q('contains','search_text',[f.search.toLowerCase()]));}
 return clauses;
}
export class AppwriteRest {
 readonly base:string;
 constructor(readonly env:AppwriteMcqEnv,readonly fetcher:Fetch=fetch){this.base=endpoint(env);}
 async request(method:string,path:string,write=false,data?:unknown,overrideKey?:string):Promise<Row>{
  const key=overrideKey??(write?this.env.MCQ_APPWRITE_WRITE_KEY:this.env.MCQ_APPWRITE_READ_KEY);
  if(!validKey(key))throw new TransportFailure('invalid_header');
  // In Workers, native fetch is a WebIDL global and MUST NOT be invoked as
  // an AppwriteRest method (illegal receiver). Match the working bare Convex
  // fetch transport, reject redirects and disable provider-side read caching.
  const fetcher=this.fetcher;
  let response:Response;
  try{response=await fetcher(this.base+path,{method,redirect:'manual',signal:AbortSignal.timeout(10_000),
   headers:{'Content-Type':'application/json','Accept':'application/json','Cache-Control':'no-store','X-Appwrite-Project':this.env.MCQ_APPWRITE_PROJECT_ID!,'X-Appwrite-Key':key,'X-Appwrite-Response-Format':'2.8.0'},
   ...(data!==undefined?{body:JSON.stringify(data)}:{})});}
  catch(e){throw new TransportFailure(transportStatus(e));}
  if(response.status>=300&&response.status<400)throw new TransportFailure('transport_redirect');
  const payload=await response.json().catch(()=>null) as Row|null;
  if(!response.ok)throw new RestFailure(response.status,typeof payload?.type==='string'?payload.type:'');
  if(!payload||typeof payload!=='object'||Array.isArray(payload))throw serviceUnavailable();
  return payload;
 }
 async list(queries:string[],txn?:string):Promise<Row[]>{
  // POST is the documented read-only createQuery endpoint. Body avoids length limits.
  const p=await this.request('POST',rowPath()+'/query',!!txn,{queries,total:false,ttl:0,...(txn?{transactionId:txn}:{})});
  if(!Array.isArray(p.rows)||p.rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw serviceUnavailable();
  return p.rows as Row[];
 }
 async transaction(ops:Operation[],rollback=false,overrideKey?:string,onPhase?:(phase:'create'|'stage'|'rollback')=>void){
  if(!ops.length)return;
  if(ops.length>maxMutation)throw new McqError(400,'Appwrite free tier permits at most 100 question writes per atomic request.');
  onPhase?.('create');
  const p=await this.request('POST','/tablesdb/transactions',true,{ttl:120},overrideKey);
  const tx=nonempty(p.$id);
  if(!validResource.test(tx)||p.status!=='pending')throw serviceUnavailable();
  const path='/tablesdb/transactions/'+encodeURIComponent(tx);
  try{
   onPhase?.('stage');
   const staged=await this.request('POST',path+'/operations',true,{operations:ops},overrideKey);
   if(staged.status!=='pending'||Number(staged.operations)!==ops.length)throw serviceUnavailable();
   onPhase?.('rollback');
   const result=await this.request('PATCH',path,true,rollback?{rollback:true}:{commit:true},overrideKey);
   if(result.status!==(rollback?'rolled_back':'committed'))throw serviceUnavailable();
  }catch(e){await this.request('PATCH',path,true,{rollback:true},overrideKey).catch(()=>{});throw e;}
 }
}
function op(action:Operation['action'],rowId:string,data?:Row):Operation{
 return {action,databaseId:dbId,tableId:questionTable,rowId,...(data?{data}:{})};
}
function checkedRows(rows:Row[],max:number){if(rows.length>max)throw serviceUnavailable();const out=rows.map(toRow);if(new Set(out.map(r=>r.id)).size!==out.length)throw serviceUnavailable();return out;}
export class AppwriteMcqStore{
 constructor(readonly connection:AppwriteRest){}
 private async active<T>(fn:()=>Promise<T>){
  // Owner-controlled Cloudflare deployment flags plus withholding staging write key.
  // Appwrite project API keys are not RLS-constrained; never install an owner key.
  if(!appwriteEnabled(this.connection.env))throw new McqError(503,'Appwrite storage awaits owner activation.');
  try{return await fn()}catch(e){if(e instanceof McqError)throw e;throw serviceUnavailable()}
 }
 async groups():Promise<Group[]>{
  return this.active(async()=>{
   const by=['university_id','subject','topic','difficulty','subject_exact','topic_exact'];
   const rows=await this.connection.list([q('groupBy',undefined,by),q('count','*',['question_count']),q('sum','missing',['missing_count']),q('max','$updatedAt',['last_at']),limit(20001)]);
   if(rows.length>20000)throw new McqError(503,'Appwrite summaries exceed the limit.');
   const groups=rows.map(r=>{const n=count(r.question_count),missing=count(r.missing_count),date=nonempty(r.last_at);if(!n||missing>n||!Number.isFinite(Date.parse(date)))throw serviceUnavailable();
    return {university_id:nonempty(r.university_id),subject:nonempty(r.subject),topic:nonempty(r.topic),difficulty:nonempty(r.difficulty),question_count:n,missing_count:missing,last_at:new Date(date).toISOString()};});
   if(new Set(groups.map(g=>JSON.stringify([g.university_id,g.subject,g.topic,g.difficulty]))).size!==groups.length)throw serviceUnavailable();
   // Verify aggregate completeness without trusting the provider's capped list total.
   const total=await this.connection.list([q('count','*',['question_count']),limit(1)]);
   if(total.length!==1||groups.reduce((n,g)=>n+g.question_count,0)!==count(total[0].question_count))throw serviceUnavailable();
   return groups;
  });
 }
 async searchCount(f:Filter):Promise<number>{
  return this.active(async()=>{const rows=await this.connection.list([...await predicates(f),q('count','*',['question_count']),limit(1)]);if(rows.length!==1)throw serviceUnavailable();return count(rows[0].question_count);});
 }
 async rows(f:Filter,take:number,offset:number,random=false):Promise<D1McqRow[]>{
  if(!Number.isSafeInteger(take)||take<0||take>2000||!Number.isSafeInteger(offset)||offset<0)throw new McqError(400,'Invalid pagination.');
  if(!take)return [];
  return this.active(async()=>checkedRows(await this.connection.list([...await predicates(f),selected,...(random?[q('orderRandom')]:[q('orderDesc','$createdAt'),q('orderAsc','$id'),q('offset',undefined,[offset])]),limit(take)]),take));
 }
 private async find(ids:string[]){
  if(!ids.length)return [];
  const distinct=[...new Set(ids)], keys=distinct.map(rawId);
  const rows=checkedRows(await this.connection.list([q('equal','$id',keys),selected,limit(keys.length)]),keys.length);
  if(rows.some(r=>!distinct.includes(r.id)))throw serviceUnavailable();return rows;
 }
 async byIds(ids:string[]){
  if(ids.length>500)throw new McqError(400,'Too many question IDs.');if(!ids.length)return [];
  return this.active(()=>this.find(ids));
 }
 async importRows(uni:Identity,batch:string,raw:IndexedRow[]){
  if(!raw.length)return;validateIdentity(uni);
  if(raw.length>100||!/^[a-z0-9-]{8,80}$/.test(batch)||raw.some(r=>!Number.isSafeInteger(r.index)||r.index<0))throw new McqError(400,'Invalid Appwrite import batch.');
  const entries=await Promise.all(raw.map(async r=>({id:idPrefix+(await hash(['boardly-unified-v1',uni.id,batch,r.index])).slice(0,32),data:{...(await stored(uni,r.input)),import_batch_id:batch}})));
  if(new Set(entries.map(x=>x.id)).size!==entries.length)throw new McqError(400,'Duplicate import row indices.');
  return this.active(async()=>{
   const existing=await this.find(entries.map(e=>e.id));
   const matches=(row:D1McqRow,e:typeof entries[number])=>allColumns.every(k=>(row as unknown as Row)[k]===(e.data as Row)[k]);
   for(const r of existing){if(!matches(r,entries.find(e=>e.id===r.id)!))throw new McqError(409,'Existing Appwrite question conflicts with this retry.');}
   const found=new Set(existing.map(r=>r.id));const remaining=entries.filter(e=>!found.has(e.id));
   if(remaining.length)await this.connection.transaction(remaining.map(e=>op('create',rawId(e.id),e.data)));
   const saved=await this.find(entries.map(e=>e.id));if(saved.length!==entries.length||saved.some(r=>!matches(r,entries.find(e=>e.id===r.id)!)))throw serviceUnavailable();
  });
 }
 async edit(id:string,uni:Identity,input:QuestionInput){
  const key=rawId(id),data=await stored(uni,input);
  return this.active(async()=>{const [before]=await this.find([id]);if(!before)throw new McqError(404,'Question not found.');
    await this.connection.transaction([op('update',key,data)]);
    const [row]=await this.find([id]);if(!row||Object.entries(parseMcq(input)).some(([k,v])=>(row as unknown as Row)[k]!==v)||row.university_id!==uni.id||row.university_slug!==uni.slug)throw serviceUnavailable();
    return row;
  });
 }
 async moveIds(ids:string[],uni:Identity){
  validateIdentity(uni);const distinct=[...new Set(ids)];if(distinct.length>100)throw new McqError(400,'Select at most 100 Appwrite questions per move.');if(!distinct.length)return;
  return this.active(async()=>{if((await this.find(distinct)).length!==distinct.length)throw new McqError(409,'Some selected questions were not found.');
   await this.connection.transaction(distinct.map(id=>op('update',rawId(id),{university_id:uni.id,university_slug:uni.slug})));
   const saved=await this.find(distinct);if(saved.length!==distinct.length||saved.some(r=>r.university_id!==uni.id||r.university_slug!==uni.slug))throw serviceUnavailable();});
 }
 async deleteIds(ids:string[]){
  const distinct=[...new Set(ids)];if(distinct.length>100)throw new McqError(400,'Select at most 100 Appwrite questions per deletion.');if(!distinct.length)return;
  return this.active(async()=>{const existing=await this.find(distinct);if(existing.length)await this.connection.transaction(existing.map(r=>op('delete',rawId(r.id))));if((await this.find(distinct)).length)throw serviceUnavailable();});
 }
}
export function createAppwriteConnection(env:AppwriteMcqEnv,fetcher?:Fetch){return new AppwriteRest(env,fetcher);}
type ProbePhase='configuration'|'initial_count'|'initial_group'|'reader_create'|'reader_stage'|'reader_rollback'|'writer_create'|'writer_stage'|'writer_rollback'|'final_count'|'final_group'|'synthetic_fixture'|'complete';
type ProbeStatus='passed'|'missing_config'|'gate_closed'|'same_credentials'|'permission_denied'|'provider_http'|'malformed_response'|'not_empty'|'unexpected_permission'|'network_or_runtime'|TransportStatus;
export type AppwriteProbeResult={ok:boolean;phase:ProbePhase;status:ProbeStatus;httpStatus?:number};
const failure=(phase:ProbePhase,status:ProbeStatus,httpStatus?:number):AppwriteProbeResult=>({ok:false,phase,status,...(httpStatus===undefined?{}:{httpStatus})});
const pass:AppwriteProbeResult={ok:true,phase:'complete',status:'passed'};
const classify=(phase:ProbePhase,e:unknown):AppwriteProbeResult=>e instanceof TransportFailure?failure(phase,e.status):e instanceof RestFailure?
 failure(phase,[401,403].includes(e.status)?'permission_denied':'provider_http',e.status>=400&&e.status<=599?e.status:undefined):
 failure(phase,e instanceof McqError?'malformed_response':'network_or_runtime');
async function emptyProof(c:AppwriteRest,when:'initial'|'final'):Promise<AppwriteProbeResult>{
 const countPhase:ProbePhase=when==='initial'?'initial_count':'final_count';
 const groupPhase:ProbePhase=when==='initial'?'initial_group':'final_group';
 try{
  const r=await c.list([q('count','*',['question_count']),limit(1)]);
  if(r.length!==1||typeof r[0].question_count!=='number'||!Number.isSafeInteger(r[0].question_count)||r[0].question_count<0)return failure(countPhase,'malformed_response');
  if(r[0].question_count!==0)return failure(countPhase,'not_empty');
 }catch(e){return classify(countPhase,e);}
 try{
  const grouped=await c.list([q('groupBy',undefined,['university_id','subject','topic','difficulty','subject_exact','topic_exact']),q('count','*',['question_count']),q('sum','missing',['missing_count']),q('max','$updatedAt',['last_at']),limit(1)]);
  if(grouped.length!==0)return failure(groupPhase,'not_empty');
 }catch(e){return classify(groupPhase,e);}
 return pass;
}
export async function appwritePreflight(env:AppwriteMcqEnv,fetcher?:Fetch):Promise<boolean>{
 // Public preflight is read-only; caller must strip the writer key.
 if(env.MCQ_APPWRITE_PREFLIGHT!=='1'||appwriteEnabled(env)||env.MCQ_APPWRITE_WRITE_KEY)return false;
 try{return (await emptyProof(createAppwriteConnection(env,fetcher),'initial')).ok;}catch{return false;}
}
/** Owner-only diagnostics reveal only fixed phases/codes and HTTP status, not credentials or provider messages. */
export async function appwriteOwnerDiagnostic(env:AppwriteMcqEnv,fetcher?:Fetch):Promise<AppwriteProbeResult>{
 if(appwriteEnabled(env)||env.MCQ_APPWRITE_PREFLIGHT!=='1')return failure('configuration','gate_closed');
 if(!env.MCQ_APPWRITE_WRITE_KEY||env.MCQ_APPWRITE_WRITE_KEY.length<8||!env.MCQ_APPWRITE_READ_KEY||env.MCQ_APPWRITE_READ_KEY.length<8)return failure('configuration','missing_config');
 if(env.MCQ_APPWRITE_WRITE_KEY===env.MCQ_APPWRITE_READ_KEY)return failure('configuration','same_credentials');
 if(!validKey(env.MCQ_APPWRITE_READ_KEY)||!validKey(env.MCQ_APPWRITE_WRITE_KEY))return failure('configuration','invalid_header');
 let c:AppwriteRest;
 try{c=createAppwriteConnection(env,fetcher);}catch{return failure('configuration','missing_config');}
 const first=await emptyProof(c,'initial');if(!first.ok)return first;
 let phase:ProbePhase='synthetic_fixture';
 try{
  const synthetic=await stored({id:'__boardly_stage__',slug:'stage',name:'Staging'},{subject:'Probe',topic:'Probe',question:'Rollback-only probe',option_a:'A1',option_b:'B2',option_c:'C3',option_d:'D4',correct_answer:'A',explanation:'',difficulty:'medium'});
  const data={...synthetic,import_batch_id:'stage-probe'},id=crypto.randomUUID().replace(/-/g,'');
  let deny=false;
  try{await c.transaction([op('create',id,data)],true,env.MCQ_APPWRITE_READ_KEY,p=>{phase='reader_'+p as ProbePhase;});}
  catch(e){deny=e instanceof RestFailure&&[401,403].includes(e.status)&&String(phase)!=='reader_rollback';if(!deny)return classify(phase,e);}
  if(!deny)return failure(phase,'unexpected_permission');
  await c.transaction([op('create',id,data)],true,undefined,p=>{phase='writer_'+p as ProbePhase;});
  return await emptyProof(c,'final');
 }catch(e){return classify(phase,e);}
}
export async function appwriteOwnerPreflight(env:AppwriteMcqEnv,fetcher?:Fetch):Promise<boolean>{
 return (await appwriteOwnerDiagnostic(env,fetcher)).ok;
}

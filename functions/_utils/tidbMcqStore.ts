import {connect,DatabaseError} from '@tidbcloud/serverless';
import {McqError,parseMcq,type QuestionInput} from './externalMcqStore';
import type {D1McqRow} from '../../src/constants/d1Universities';
import type {Filter,Group,Identity,IndexedRow} from './unifiedMcqStore';
export interface TidbMcqEnv {MCQ_TIDB_ENABLED?:string;MCQ_TIDB_PREFLIGHT?:string;MCQ_TIDB_READ_URL?:string;MCQ_TIDB_WRITE_URL?:string}
export const tidbEnabled=(e:TidbMcqEnv)=>e.MCQ_TIDB_ENABLED==='1';
type V=string|number;type Row=Record<string,unknown>;
export interface TidbSession {query(sql:string,args?:V[]):Promise<{rows:Row[];affected:number}>}
export interface TidbConnection {transaction<T>(write:boolean,fn:(db:TidbSession)=>Promise<T>):Promise<T>}
const gateway='gateway01.ap-southeast-1.prod.aws.tidbcloud.com';
const endpoint='https://http-'+gateway+'/v1beta/sql';
// The upstream HTTPS driver substitutes values into SQL client-side. Compile
// only static '?' templates, using UTF-8 hex literals rather than its escape
// function; neither SQL mode nor quotation marks can alter the statement.
export function tidbStatement(sql:string,args:V[]):string{
 let position=0;
 const result=sql.replace(/\?/g,()=>{const v=args[position++];if(typeof v==='number'){if(!Number.isSafeInteger(v))throw new McqError(400,'Invalid TiDB number.');return String(v)}if(typeof v!=='string')throw new McqError(400,'Invalid TiDB SQL argument.');const hex=Array.from(new TextEncoder().encode(v),x=>x.toString(16).padStart(2,'0')).join('');return "CONVERT(X'"+hex+"' USING utf8mb4)"});
 if(position!==args.length)throw new McqError(400,'Invalid TiDB argument count.');return result
}
export function createTidbConnection(env:TidbMcqEnv,fetcher:typeof fetch=fetch):TidbConnection{return {async transaction<T>(write:boolean,fn:(db:TidbSession)=>Promise<T>){
 const url=write?env.MCQ_TIDB_WRITE_URL:env.MCQ_TIDB_READ_URL;
 if(!url||env.MCQ_TIDB_READ_URL===env.MCQ_TIDB_WRITE_URL)throw new McqError(503,'TiDB storage is not configured.');
 const u=new URL(url);if(u.protocol!=='mysql:'||u.hostname!==gateway||u.port||u.pathname!=='/boardly_mcq'||u.search||u.hash||!u.username||!u.password)throw new McqError(503,'TiDB binding is invalid.');
 const c=connect({url,fullResult:true,debug:false,fetch:async(input,init)=>{
   if(input!==endpoint)throw new McqError(503,'Unverified TiDB endpoint.');
   const r=await fetcher(input,{...init,redirect:'manual',signal:AbortSignal.timeout(10000)});
   if(r.status>=300&&r.status<400)throw new McqError(503,'TiDB endpoint redirected.');
   return r;
 }});
 const tx=await c.begin({isolation:write?'READ COMMITTED':'REPEATABLE READ'});
 const db:TidbSession={async query(sql,args=[]){const result=await tx.execute(tidbStatement(sql,args));return {rows:(result.rows??[]) as Row[],affected:Number(result.rowsAffected??0)}}};
 try{const out=await fn(db);await tx.commit();return out}catch(e){await tx.rollback().catch(()=>{});throw e}
}}}
const table='boardly_mcq.questions',topics='boardly_mcq.topic_rollup';
const cols='id,university_id,university_slug,import_batch_id,subject,topic,question,option_a,option_b,option_c,option_d,correct_answer,explanation,difficulty,created_at';
const fields=cols.split(',');
const placeholders=(n:number)=>Array(n).fill('?').join(',');
const validId=(s:string)=>/^ext-tidb-q-[0-9a-f]{32}$/.test(s);
function idsBound(ids:string[],cap:number){if(ids.length>cap||ids.some(x=>!validId(x)))throw new McqError(400,'Invalid TiDB question selection.');return [...new Set(ids)]}
function count(v:unknown){const n=Number(v);if(!Number.isSafeInteger(n)||n<0)throw new McqError(503,'TiDB counts unavailable.');return n}
function toRow(r:Row):D1McqRow{if(!validId(String(r.id))||typeof r.university_id!=='string'||!r.university_id||typeof r.created_at!=='string')throw new McqError(503,'TiDB question unavailable.');return {id:String(r.id),university_id:r.university_id,university_slug:String(r.university_slug||''),import_batch_id:String(r.import_batch_id||''),created_at:r.created_at,...parseMcq(r)}}
function argumentsFor(r:D1McqRow):V[]{return fields.map(k=>String(r[k as keyof D1McqRow]??''))}
function filter(f:Filter){const where:string[]=[],args:V[]=[];const add=(column:string,v:string,exact:boolean)=>{where.push(exact?column+'=?':'LOWER('+column+')=LOWER(?)');args.push(v)};if(f.universityId)add('university_id',f.universityId,true);if(f.subject)add('subject',f.subject,!!f.exact);if(f.topic)add('topic',f.topic,!!f.exact);if(f.difficulty)add('difficulty',f.difficulty,false);if(f.search){if(f.search.length>250)throw new McqError(400,'Search too long.');const keys=['question','option_a','option_b','option_c','option_d','topic'];where.push('('+keys.map(k=>'LOWER('+k+') LIKE LOWER(?)').join(' OR ')+')');args.push(...keys.map(()=>'%'+f.search+'%'))}return {where:where.length?' WHERE '+where.join(' AND '):'',args}}
function key(r:D1McqRow){return [r.university_id,r.subject,r.topic,r.difficulty] as string[]}
const keyWhere='university_id=? AND subject=? AND topic=? AND difficulty=?';
async function refresh(db:TidbSession,rows:D1McqRow[]){
 const keys=[...new Map(rows.map(r=>[JSON.stringify(key(r)),key(r)])).values()];if(!keys.length)return;
 const where=keys.map(()=> '('+keyWhere+')').join(' OR '),args=keys.flat();
 const groups=(await db.query("SELECT university_id,subject,topic,difficulty,COUNT(*) AS question_count,COALESCE(SUM(explanation=''),0) AS missing_count,MAX(created_at) AS last_at FROM "+table+" WHERE "+where+" GROUP BY university_id,subject,topic,difficulty",args)).rows;
 const found=new Set(groups.map(g=>JSON.stringify([g.university_id,g.subject,g.topic,g.difficulty])));
 const missing=keys.filter(k=>!found.has(JSON.stringify(k)));
 if(missing.length)await db.query('DELETE FROM '+topics+' WHERE '+missing.map(()=> '('+keyWhere+')').join(' OR '),missing.flat());
 if(groups.length)await db.query('INSERT INTO '+topics+'(university_id,subject,topic,difficulty,question_count,missing_count,last_at) VALUES '+groups.map(()=>'(?,?,?,?,?,?,?)').join(',')+' ON DUPLICATE KEY UPDATE question_count=VALUES(question_count),missing_count=VALUES(missing_count),last_at=VALUES(last_at)',groups.flatMap(g=>[String(g.university_id),String(g.subject),String(g.topic),String(g.difficulty),count(g.question_count),count(g.missing_count),String(g.last_at)]));
}
async function getRows(db:TidbSession,ids:string[]):Promise<D1McqRow[]>{if(!ids.length)return [];const r=await db.query('SELECT '+cols+' FROM '+table+' WHERE id IN ('+placeholders(ids.length)+')',ids);return r.rows.map(toRow)}
async function makeId(u:string,batch:string,index:number){const h=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['boardly-unified-v1',u,batch,index]))));return 'ext-tidb-q-'+Array.from(h.slice(0,16),b=>b.toString(16).padStart(2,'0')).join('')}
export class TidbMcqStore{
 constructor(readonly connection:TidbConnection){}
 private async run<T>(write:boolean,fn:(db:TidbSession)=>Promise<T>){try{return await this.connection.transaction(write,async db=>{const state=(await db.query('SELECT state FROM boardly_mcq.control WHERE id=1')).rows[0];if(state?.state!=='active')throw new McqError(503,'TiDB storage is staging.');if(write){const lock=await db.query('UPDATE boardly_mcq.write_lock SET serial=serial+1 WHERE id=1');if(lock.affected!==1)throw new McqError(503,'TiDB write lock unavailable.');}return fn(db)})}catch(e){if(e instanceof McqError)throw e;throw new McqError(503,'TiDB question storage temporarily unavailable. Retry the same request.')}}
 async groups():Promise<Group[]>{return this.run(false,async db=>{const r=await db.query('SELECT university_id,subject,topic,difficulty,question_count,missing_count,last_at FROM '+topics+' LIMIT 20001');if(r.rows.length>20000)throw new McqError(503,'TiDB summary limit.');return r.rows.map(x=>({university_id:String(x.university_id),subject:String(x.subject),topic:String(x.topic),difficulty:String(x.difficulty),question_count:count(x.question_count),missing_count:count(x.missing_count),last_at:String(x.last_at)}))})}
 async searchCount(f:Filter){return this.run(false,async db=>{const c=filter(f);return count((await db.query('SELECT COUNT(*) AS n FROM '+table+c.where,c.args)).rows[0]?.n)})}
 async rows(f:Filter,limit:number,offset:number,random=false){if(limit<=0)return [];if(!Number.isSafeInteger(limit)||limit>2000||!Number.isSafeInteger(offset)||offset<0)throw new McqError(400,'Invalid pagination.');const c=filter(f);return this.run(false,async db=>(await db.query('SELECT '+cols+' FROM '+table+c.where+(random?' ORDER BY RAND()':' ORDER BY created_at DESC,id ASC')+' LIMIT ? OFFSET ?',[...c.args,limit,random?0:offset])).rows.map(toRow))}
 async byIds(ids:string[]){const list=idsBound(ids,500);if(!list.length)return [];return this.run(false,db=>getRows(db,list))}
 async importRows(u:Identity,batch:string,raw:IndexedRow[]){if(!raw.length)return;if(raw.length>100)throw new McqError(400,'Invalid TiDB import size.');const now=new Date().toISOString();const expected=await Promise.all(raw.map(async r=>({id:await makeId(u.id,batch,r.index),university_id:u.id,university_slug:u.slug,import_batch_id:batch,created_at:now,...parseMcq(r.input)})));await this.run(true,async db=>{const prior=new Map((await getRows(db,expected.map(x=>x.id))).map(x=>[x.id,x]));const additions=expected.filter(x=>!prior.has(x.id));for(const e of expected){const p=prior.get(e.id);if(p&&Object.entries(e).some(([k,v])=>k!=='created_at'&&p[k as keyof D1McqRow]!==v))throw new McqError(409,'TiDB question conflicts with import retry.');}if(additions.length){await db.query('INSERT INTO '+table+'('+cols+') VALUES '+additions.map(()=> '('+placeholders(fields.length)+')').join(','),additions.flatMap(argumentsFor));await refresh(db,additions)}})}
 async edit(id:string,u:Identity,input:QuestionInput){idsBound([id],1);const q=parseMcq(input);return this.run(true,async db=>{const old=(await getRows(db,[id]))[0];if(!old)throw new McqError(404,'TiDB question not found.');const next={...old,...q,university_id:u.id,university_slug:u.slug};await db.query('UPDATE '+table+' SET '+fields.filter(k=>k!=='id').map(k=>k+'=?').join(',')+' WHERE id=?',[...argumentsFor(next).slice(1),id]);await refresh(db,[old,next]);return next})}
 async moveIds(ids:string[],u:Identity){const list=idsBound(ids,100);if(!list.length)return;await this.run(true,async db=>{const old=await getRows(db,list);if(old.length!==list.length)throw new McqError(404,'TiDB questions not found.');await db.query('UPDATE '+table+' SET university_id=?,university_slug=? WHERE id IN ('+placeholders(list.length)+')',[u.id,u.slug,...list]);await refresh(db,[...old,...old.map(x=>({...x,university_id:u.id,university_slug:u.slug}))])})}
 async deleteIds(ids:string[]){const list=idsBound(ids,100);if(!list.length)return;await this.run(true,async db=>{const old=await getRows(db,list);if(!old.length)return;await db.query('DELETE FROM '+table+' WHERE id IN ('+placeholders(list.length)+')',list);await refresh(db,old)})}
}

export type TidbProbePhase='configuration'|'reader_gate'|'reader_insert'|'writer_gate'|'store_gate'|'writer_rollback'|'final_count';
export type TidbProbeFailure={ok:false;phase:TidbProbePhase;status:'gate_closed'|'missing_config'|'invalid_binding'|'provider_http'|'sql_error'|'unexpected_permission'|'not_staging'|'rollback_unverified'|'not_empty'|'transport_error'|'transport_timeout'|'unavailable';providerHttpStatus?:number};
export type TidbProbeResult={ok:true}|TidbProbeFailure;
let cachedProbe:{until:number;promise:Promise<TidbProbeResult>}|undefined;
export async function tidbPreflightDiagnostic(env:TidbMcqEnv,override?:TidbConnection):Promise<TidbProbeResult>{
 if(env.MCQ_TIDB_PREFLIGHT!=='1'||tidbEnabled(env))return {ok:false,phase:'configuration',status:'gate_closed'};
 if(!override&&cachedProbe&&cachedProbe.until>Date.now())return cachedProbe.promise;
 const promise=(async():Promise<TidbProbeResult>=>{
   let phase:TidbProbePhase='configuration';
   let providerHttpStatus:number|undefined;
   const failure=(status:TidbProbeFailure['status']):TidbProbeFailure=>({ok:false,phase,status,...(providerHttpStatus!==undefined?{providerHttpStatus}:{})});
   const classify=(e:unknown):TidbProbeFailure=>{
     if(providerHttpStatus!==undefined)return failure('provider_http');
     if(e instanceof DatabaseError)return failure('sql_error');
     if(e instanceof McqError&&phase==='configuration')return failure('invalid_binding');
     if(e instanceof Error&&(e.name==='TimeoutError'||e.name==='AbortError'))return failure('transport_timeout');
     if(e instanceof TypeError)return failure('transport_error');
     return failure('unavailable');
   };
   // Only expose an allowlisted stage and HTTP status, never remote messages,
   // connection URLs, SQL or credentials. Probe is superadmin-only.
   const fetcher:typeof fetch=async(input,init)=>{
     const r=await fetch(input,init);
     if(r.status>=400&&r.status<=599)providerHttpStatus=r.status;
     return r;
   };
   try{
     if(!override&&(!env.MCQ_TIDB_READ_URL||!env.MCQ_TIDB_WRITE_URL))return failure('missing_config');
     const c=override??createTidbConnection(env,fetcher);
     phase='reader_gate';
     const gate=await c.transaction(false,async db=>(await db.query('SELECT state,revision FROM boardly_mcq.control WHERE id=1')).rows[0]);
     if(gate?.state!=='staging'||count(gate.revision)!==0)return failure('not_staging');
     const denied=(e:unknown)=>e instanceof DatabaseError&&(['1142','1143','1044','ER_TABLEACCESS_DENIED_ERROR','ER_DBACCESS_DENIED_ERROR','ER_COLUMNACCESS_DENIED_ERROR'].includes(String(e.details?.code))||/command denied to user.+for table|access denied for user.+to database/i.test(e.message));
     const abort=new Error('rollback probe');
     phase='reader_insert';providerHttpStatus=undefined;
     try{await c.transaction(false,async db=>{await db.query("INSERT INTO boardly_mcq.stage_probe(id) VALUES('boardly-tidb-read-probe')");throw abort;});return failure('unexpected_permission')}catch(e){if(e===abort)return failure('unexpected_permission');if(!denied(e))return classify(e)}
     phase='writer_gate';providerHttpStatus=undefined;
     try{await c.transaction(true,async db=>{await db.query("UPDATE boardly_mcq.control SET state=state WHERE id=1");throw abort;});return failure('unexpected_permission')}catch(e){if(e===abort)return failure('unexpected_permission');if(!denied(e))return classify(e)}
     phase='store_gate';providerHttpStatus=undefined;
     try{await new TidbMcqStore(c).groups();return failure('unexpected_permission')}catch(e){if(!(e instanceof McqError&&e.message==='TiDB storage is staging.'))return classify(e)}
     phase='writer_rollback';providerHttpStatus=undefined;
     try{await c.transaction(true,async db=>{await db.query("INSERT INTO boardly_mcq.stage_probe(id) VALUES('boardly-tidb-stage-probe')");throw abort;});return failure('rollback_unverified')}catch(e){if(e!==abort)return classify(e)}
     phase='final_count';providerHttpStatus=undefined;
     const empty=await c.transaction(true,async db=>count((await db.query('SELECT COUNT(*) AS n FROM boardly_mcq.stage_probe')).rows[0]?.n)===0);
     return empty?{ok:true}:failure('not_empty');
   }catch(e){return classify(e)}
 })();
 if(!override)cachedProbe={until:Date.now()+60_000,promise};return promise
}
export async function tidbPreflight(env:TidbMcqEnv,override?:TidbConnection):Promise<boolean>{return (await tidbPreflightDiagnostic(env,override)).ok}

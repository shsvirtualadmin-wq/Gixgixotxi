import {createClient} from '@libsql/client/web';
import {McqError,parseMcq,type QuestionInput} from './externalMcqStore';
import type {D1McqRow} from '../../src/constants/d1Universities';
import type {Filter,Group,Identity,IndexedRow} from './unifiedMcqStore';
export interface TursoMcqEnv {MCQ_TURSO_ENABLED?:string;MCQ_TURSO_PREFLIGHT?:string;MCQ_TURSO_DATABASE_URL?:string;MCQ_TURSO_READ_TOKEN?:string;MCQ_TURSO_WRITE_TOKEN?:string}
type Value=string|number|null;
type Row=Record<string,unknown>;
export interface TursoSession{query(sql:string,args?:Value[]):Promise<{rows:Row[];rowCount:number}>}
export interface TursoConnection{transaction<T>(write:boolean,fn:(db:TursoSession)=>Promise<T>):Promise<T>}
const expectedHost='boardly-mcq-bank-shsvirtualadmin-wq.aws-ap-southeast-1.turso.io';
export const tursoEnabled=(e:TursoMcqEnv)=>e.MCQ_TURSO_ENABLED==='1';
function providerUrl(url:string){const parsed=new URL(url);if(!['https:','libsql:'].includes(parsed.protocol)||parsed.hostname!==expectedHost||parsed.port||parsed.username||parsed.password||parsed.pathname!=='/'&&parsed.pathname!==''||parsed.search||parsed.hash)throw Error('Unverified Turso endpoint');return 'https://'+expectedHost}
export function createTursoConnection(env:TursoMcqEnv):TursoConnection{
 return {async transaction<T>(write:boolean,fn:(db:TursoSession)=>Promise<T>){
   // Separate secrets, never sent to the browser. Even reading an answer key
   // goes through a database-scoped read-only server token.
   const token=write?env.MCQ_TURSO_WRITE_TOKEN:env.MCQ_TURSO_READ_TOKEN;
   if(!token||!env.MCQ_TURSO_DATABASE_URL)throw new McqError(503,'Turso connection is not configured.');
   const client=createClient({url:providerUrl(env.MCQ_TURSO_DATABASE_URL),authToken:token,concurrency:2});
   try{
     const tx=await client.transaction(write?'write':'read');
     const adapter:TursoSession={async query(sql,args=[]){const r=await tx.execute({sql,args});return {rows:r.rows.map(row=>({...row})),rowCount:r.rowsAffected}}};
     try{const result=await fn(adapter);await tx.commit();return result}
     catch(e){await tx.rollback().catch(()=>{});throw e}
     finally{tx.close()}
   }finally{client.close()}
 }}
}
async function active(db:TursoSession){const result=await db.query('SELECT state,provider FROM storage_gate WHERE singleton=1');if(result.rows.length!==1||result.rows[0].provider!=='turso'||result.rows[0].state!=='active')throw new McqError(503,'Turso storage is awaiting activation.')}
function numeric(v:unknown){const n=Number(v);if(!Number.isSafeInteger(n)||n<0)throw new McqError(503,'Turso count unavailable.');return n}
function toRow(r:Row):D1McqRow{return {id:String(r.id),university_id:String(r.university_id),university_slug:String(r.university_slug||''),import_batch_id:String(r.import_batch_id||''),subject:String(r.subject),topic:String(r.topic),question:String(r.question),option_a:String(r.option_a),option_b:String(r.option_b),option_c:String(r.option_c),option_d:String(r.option_d),correct_answer:r.correct_answer as D1McqRow['correct_answer'],explanation:String(r.explanation||''),difficulty:r.difficulty as D1McqRow['difficulty'],created_at:String(r.created_at)}}
const cols='id,university_id,university_slug,import_batch_id,subject,topic,question,option_a,option_b,option_c,option_d,correct_answer,explanation,difficulty,created_at';
function condition(f:Filter){const binds:Value[]=[];const clauses:string[]=[];
 const add=(c:string,v:string,exact:boolean)=>{binds.push(v);clauses.push(c+'=?'+(exact?'':' COLLATE NOCASE'))};
 if(f.universityId)add('university_id',f.universityId,true);
 if(f.subject)add('subject',f.subject,!!f.exact);
 if(f.topic)add('topic',f.topic,!!f.exact);
 if(f.difficulty)add('difficulty',f.difficulty,false);
 if(f.search){const keys=['question','option_a','option_b','option_c','option_d','topic'];clauses.push('('+keys.map(c=>c+' LIKE ?').join(' OR ')+')');for(const _ of keys)binds.push('%'+f.search+'%')}
 return {where:clauses.length?' WHERE '+clauses.join(' AND '):'',binds}
}
async function idFor(uni:string,batch:string,index:number){const a=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['boardly-unified-v1',uni,batch,index]))));return 'ext-turso-q-'+Array.from(a.slice(0,16),n=>n.toString(16).padStart(2,'0')).join('')}
async function ensureBank(db:TursoSession,uni:Identity){await db.query('INSERT INTO mcq_banks(canonical_university_id,university_slug,name) VALUES(?,?,?) ON CONFLICT(canonical_university_id) DO NOTHING',[uni.id,uni.slug,uni.name])}
export class TursoMcqStore {
 constructor(readonly connection:TursoConnection){}
 private async run<T>(write:boolean,fn:(db:TursoSession)=>Promise<T>){try{return await this.connection.transaction(write,async db=>{await active(db);return fn(db)})}catch(e){if(e instanceof McqError)throw e;throw new McqError(503,'Turso question storage temporarily unavailable. Retry the same request.');}}
 async groups():Promise<Group[]>{return this.run(false,async db=>{
   const r=await db.query('SELECT university_id,subject,topic,difficulty,question_count,missing_count,last_at FROM mcq_topics LIMIT 20001');
   if(r.rows.length>20000)throw new McqError(503,'Turso summaries exceed the limit.');
   return r.rows.map(x=>({university_id:String(x.university_id),subject:String(x.subject),topic:String(x.topic),difficulty:String(x.difficulty),question_count:numeric(x.question_count),missing_count:numeric(x.missing_count),last_at:String(x.last_at)}))
 })}
 async searchCount(f:Filter){return this.run(false,async db=>{const {where,binds}=condition(f);return numeric((await db.query('SELECT COUNT(*) AS n FROM mcq_questions'+where,binds)).rows[0]?.n)})}
 async rows(f:Filter,limit:number,offset:number,random=false){if(limit<=0)return [];if(limit>2000||offset<0||!Number.isSafeInteger(offset))throw new McqError(400,'Invalid pagination.');
 return this.run(false,async db=>{const {where,binds}=condition(f);const order=random?' ORDER BY RANDOM()':' ORDER BY created_at DESC, id ASC';
 return (await db.query('SELECT '+cols+' FROM mcq_questions'+where+order+' LIMIT ? OFFSET ?',[...binds,limit,random?0:offset])).rows.map(toRow)})}
 async byIds(ids:string[]){if(!ids.length)return [];if(ids.length>500)throw new McqError(400,'Too many question IDs.');return this.run(false,async db=>(await db.query('SELECT '+cols+' FROM mcq_questions WHERE id IN ('+ids.map(()=>'?').join(',')+')',ids)).rows.map(toRow))}
 async importRows(uni:Identity,batch:string,raw:IndexedRow[]){
  if(!raw.length)return;
  const entries=await Promise.all(raw.map(async r=>({id:await idFor(uni.id,batch,r.index),...parseMcq(r.input)})));
  await this.run(true,async db=>{
    await ensureBank(db,uni);
    for(let i=0;i<entries.length;i+=40){
      const chunk=entries.slice(i,i+40);
      await db.query('INSERT INTO mcq_questions(id,university_id,university_slug,import_batch_id,subject,topic,question,option_a,option_b,option_c,option_d,correct_answer,explanation,difficulty) VALUES '+chunk.map(()=>'(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').join(',')+' ON CONFLICT(id) DO NOTHING',chunk.flatMap(e=>[e.id,uni.id,uni.slug,batch,e.subject,e.topic,e.question,e.option_a,e.option_b,e.option_c,e.option_d,e.correct_answer,e.explanation,e.difficulty]));
    }
    const saved=(await db.query('SELECT '+cols+' FROM mcq_questions WHERE university_id=? AND id IN ('+entries.map(()=>'?').join(',')+')',[uni.id,...entries.map(e=>e.id)])).rows.map(toRow);
    for(const e of entries){const row=saved.find(r=>r.id===e.id);if(!row||Object.entries(e).some(([k,v])=>(row as any)[k]!==v))throw new McqError(409,'Existing Turso question conflicts with this retry.')}
  })
 }
 async edit(id:string,uni:Identity,input:QuestionInput){
  const q=parseMcq(input);return this.run(true,async db=>{await ensureBank(db,uni);
    const r=await db.query("UPDATE mcq_questions SET university_id=?,university_slug=?,subject=?,topic=?,question=?,option_a=?,option_b=?,option_c=?,option_d=?,correct_answer=?,explanation=?,difficulty=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?",[uni.id,uni.slug,q.subject,q.topic,q.question,q.option_a,q.option_b,q.option_c,q.option_d,q.correct_answer,q.explanation,q.difficulty,id]);
    if(r.rowCount!==1)throw new McqError(404,'Question not found.');
    return toRow((await db.query('SELECT '+cols+' FROM mcq_questions WHERE id=?',[id])).rows[0]);
  })
 }
 async moveIds(ids:string[],uni:Identity){if(!ids.length)return;return this.run(true,async db=>{await ensureBank(db,uni);
  for(let i=0;i<ids.length;i+=75){const chunk=[...new Set(ids.slice(i,i+75))];const r=await db.query("UPDATE mcq_questions SET university_id=?,university_slug=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id IN ("+chunk.map(()=>'?').join(',')+')',[uni.id,uni.slug,...chunk]);if(r.rowCount!==chunk.length)throw new McqError(409,'Some selected questions were not found.')}
 })}
 async deleteIds(ids:string[]){if(!ids.length)return;return this.run(true,async db=>{for(let i=0;i<ids.length;i+=75){const chunk=ids.slice(i,i+75);await db.query('DELETE FROM mcq_questions WHERE id IN ('+chunk.map(()=>'?').join(',')+')',chunk)}})}
}

let preflightCache:{until:number;result:Promise<boolean>}|null=null;
export function tursoPreflight(env:TursoMcqEnv):Promise<boolean>{
 if(env.MCQ_TURSO_PREFLIGHT!=='1')return Promise.resolve(false);
 if(preflightCache&&preflightCache.until>Date.now())return preflightCache.result;
 const run=(async()=>{
   try{
     const conn=createTursoConnection(env);
     const staging=await conn.transaction(false,async db=>{
       const gate=(await db.query('SELECT state,provider FROM storage_gate WHERE singleton=1')).rows[0];
       const q=(await db.query('SELECT COUNT(*) AS n FROM mcq_questions')).rows[0];
       const b=(await db.query('SELECT COUNT(*) AS n FROM mcq_banks')).rows[0];
       return gate?.state==='staging'&&gate?.provider==='turso'&&Number(q?.n)===0&&Number(b?.n)===0;
     });
     if(!staging)return false;
     const rollbackMarker=new Error('Unexpected probe succeeded; roll back');
     // Prove read-only credentials cannot perform even an identity update.
     let readDenied=false;
     try{
       const readAsWrite=createTursoConnection({...env,MCQ_TURSO_WRITE_TOKEN:env.MCQ_TURSO_READ_TOKEN});
       await readAsWrite.transaction(true,async db=>{await db.query('UPDATE storage_gate SET state=state WHERE singleton=1');throw rollbackMarker});
     }catch(e){const message=String(e instanceof Error?e.message:e);readDenied=e!==rollbackMarker&&/read.?only|authoriz|permission|forbidden|denied|SQLITE_AUTH|\b403\b/i.test(message);}
     if(!readDenied)return false;
     let stagingDenied=false;
     try{
       await conn.transaction(true,async db=>{const gate=(await db.query('SELECT state,provider FROM storage_gate WHERE singleton=1')).rows[0];if(gate?.state!=='staging'||gate?.provider!=='turso')throw rollbackMarker;await db.query("INSERT INTO mcq_banks(canonical_university_id,university_slug,name) VALUES('__boardly_stage_probe__','probe','probe')");throw rollbackMarker;});
     }catch(e){stagingDenied=e!==rollbackMarker&&/storage is staging/i.test(String(e instanceof Error?e.message:e))}
     return stagingDenied;
   }catch{return false;}
 })();
 preflightCache={until:Date.now()+60_000,result:run};return run;
}

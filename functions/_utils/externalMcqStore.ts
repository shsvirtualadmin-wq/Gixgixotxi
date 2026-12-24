import { Client } from 'pg';

export type Provider = 'neon' | 'supabase';
export type Difficulty = 'easy' | 'medium' | 'hard';
export interface PgSession {
  query<T extends Record<string, unknown>>(sql: string, values?: readonly unknown[]): Promise<{ rows: T[]; rowCount: number }>;
}
export interface PgConnection { transaction<T>(fn:(db:PgSession)=>Promise<T>):Promise<T> }
export interface McqBinding { connectionString:string }
export interface McqKV { get(key:string,type:'json'):Promise<unknown>; put(key:string,value:string,opts:{expirationTtl:number}):Promise<void> }
export class StagingStorageError extends Error {}
export class McqError extends Error {
  constructor(readonly status:number,message:string){super(message)}
}
export const providers = ['neon','supabase'] as const;
export function providerForBank(id:string):Provider {
  const m = /^ext-(neon|supabase)-[a-z0-9][a-z0-9-]{2,62}$/.exec(id);
  if(!m) throw new McqError(400,'Invalid external bank.');
  return m[1] as Provider;
}
export function providerForQuestion(id:string):Provider {
  const m = /^ext-(neon|supabase)-q-[0-9a-f]{32}$/.exec(id);
  if(!m) throw new McqError(400,'Invalid external question.');
  return m[1] as Provider;
}
export function createPgConnection(binding:McqBinding):PgConnection {
  return { async transaction<T>(fn:(db:PgSession)=>Promise<T>):Promise<T>{
    const client=new Client({connectionString:binding.connectionString,connectionTimeoutMillis:6000,query_timeout:8000});
    try {
      await client.connect();
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      await client.query("SET LOCAL statement_timeout = '7s'");
      const db:PgSession={async query<T extends Record<string,unknown>>(sql:string,values:readonly unknown[]=[]){
        const r=await client.query(sql,[...values]);return {rows:r.rows as T[],rowCount:r.rowCount??0};
      }};
      try{const r=await fn(db);await client.query('COMMIT');return r}
      catch(e){await client.query('ROLLBACK').catch(()=>{});throw e}
    } finally {await client.end().catch(()=>{})}
  }};
}
export type Bank = { id:string;name:string;university_slug:string;question_count:number;version:string;created_at:string };
export type QuestionInput = { subject:string;topic:string;question:string;option_a:string;option_b:string;option_c:string;option_d:string;correct_answer:'A'|'B'|'C'|'D';explanation:string;difficulty:Difficulty };
export type Question = QuestionInput & {id:string;university_id:string;created_at:string};
export type PublicQuestion = Omit<Question,'correct_answer'|'explanation'>;
export type Topic = {subject:string;topic:string;difficulty:Difficulty;count:number};
export type BankPage = {bank:Bank;questions:PublicQuestion[];total:number;limit:number;offset:number;hasMore:boolean};
type Row=Record<string,unknown>;
const PUBLIC_COLS='id, university_id, subject, topic, question, option_a, option_b, option_c, option_d, difficulty, created_at';
const FULL_COLS=PUBLIC_COLS+', correct_answer, explanation';
function count(value:unknown):number{
  const n=Number(value);
  if(!Number.isSafeInteger(n)||n<0)throw new McqError(503,'Question count is unavailable.');
  return n;
}
function bankRow(row:Row):Bank {
  return { id:String(row.id),name:String(row.name),university_slug:String(row.university_slug),question_count:count(row.question_count),version:String(row.version),created_at:String(row.created_at)};
}
function str(value:unknown,name:string,max:number,optional=false):string {
  if(typeof value!=='string'){if(optional&&value==null)return '';throw new McqError(400,name+' is required.')}
  const s=value.trim();
  if((!optional&&!s)||s.length>max) throw new McqError(400,name+' is invalid or too long.');
  return s;
}
export function parseMcq(raw:unknown):QuestionInput {
  if(!raw||typeof raw!=='object')throw new McqError(400,'Invalid question row.');
  const r=raw as Row;
  const option_a=str(r.option_a,'Option A',2000), option_b=str(r.option_b,'Option B',2000),
    option_c=str(r.option_c,'Option C',2000),option_d=str(r.option_d,'Option D',2000);
  if(new Set([option_a,option_b,option_c,option_d]).size!==4)throw new McqError(400,'All four options must be distinct.');
  const answer=str(r.correct_answer,'Correct answer',1).toUpperCase();
  const difficulty=str(r.difficulty??'medium','Difficulty',10).toLowerCase();
  if(!/^[ABCD]$/.test(answer)||!['easy','medium','hard'].includes(difficulty))throw new McqError(400,'Invalid correct answer or difficulty.');
  return {
    subject:str(r.subject,'Subject',120),topic:str(r.topic,'Topic',160),question:str(r.question,'Question',8000),
    option_a,option_b,option_c,option_d,correct_answer:answer as QuestionInput['correct_answer'],
    explanation:str(r.explanation,'Explanation',8000,true),difficulty:difficulty as Difficulty,
  };
}
export type Filters={subject?:string;topic?:string;difficulty?:Difficulty};
function filterSql(bankId:string,filters:Filters){
  const values:unknown[]=[bankId]; const parts=['university_id=$1'];
  for(const col of ['subject','topic','difficulty'] as const){
    if(filters[col]){values.push(filters[col]);parts.push(col+'=$'+values.length)}
  }
  return {values,where:parts.join(' AND '),rollupWhere:parts.join(' AND ').replace('university_id','bank_id')};
}
const uuid=()=>crypto.randomUUID().replace(/-/g,'');
/** Deterministic import ID: retries of the same immutable batch/row do not duplicate. */
async function questionId(provider:Provider,bankId:string,batch:string,index:number){
  const data=new TextEncoder().encode(JSON.stringify([provider,bankId,batch,index]));
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  return 'ext-'+provider+'-q-'+Array.from(hash.slice(0,16),b=>b.toString(16).padStart(2,'0')).join('');
}
function assertScope(provider:Provider,id:string){if(providerForBank(id)!==provider)throw new McqError(400,'Bank belongs to another provider.')}
export async function active(db:PgSession,provider:Provider|'aiven'){
  const {rows}=await db.query<{state:string;provider:string;restricted:boolean}>(`SELECT state,provider,
    current_user='boardly_mcq_runtime' AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls
    AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=pg_roles.oid)
    AND NOT has_table_privilege(current_user,'boardly_mcq.storage_gate','UPDATE')
    AND row_security_active('boardly_mcq.mcqs') AS restricted
    FROM boardly_mcq.storage_gate CROSS JOIN pg_roles WHERE singleton=true AND rolname=current_user`);
  if(rows.length!==1 || rows[0].restricted!==true)throw new McqError(503,'Restricted storage connection not verified.');
  if(rows[0].state==='staging')throw new StagingStorageError('Storage provider is still staging.');
  if(rows[0].state!=='active'||rows[0].provider!==provider)throw new McqError(503,'This storage provider is not active.');
}
async function readBank(db:PgSession,id:string){
  const {rows}=await db.query('SELECT id,name,university_slug,question_count,version,created_at FROM boardly_mcq.banks WHERE id=$1',[id]);
  if(!rows[0])throw new McqError(404,'External bank not found.');
  return bankRow(rows[0]);
}
function pub(row:Row):PublicQuestion {
  // Explicit whitelist: cached/read student pages never contain answer keys.
  return {id:String(row.id),university_id:String(row.university_id),subject:String(row.subject),topic:String(row.topic),
    question:String(row.question),option_a:String(row.option_a),option_b:String(row.option_b),option_c:String(row.option_c),
    option_d:String(row.option_d),difficulty:row.difficulty as Difficulty,created_at:String(row.created_at)};
}
function full(row:Row):Question {return {...pub(row),correct_answer:row.correct_answer as QuestionInput['correct_answer'],explanation:String(row.explanation||'')}}
async function cacheKey(bank:Bank,filters:Filters,limit:number,offset:number) {
  const v=new TextEncoder().encode(JSON.stringify([bank.id,bank.version,filters,limit,offset]));
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',v));
  return 'mcq:public-page:v1:'+Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('');
}
export class ExternalMcqStore {
  constructor(readonly provider:Provider,readonly connection:PgConnection,readonly cache?:McqKV){}
  async probe(){
    return this.connection.transaction(async db=>{
      const {rows}=await db.query(`SELECT current_user='boardly_mcq_runtime' AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls
        AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=pg_roles.oid) AS restricted,
        NOT has_table_privilege(current_user,'boardly_mcq.storage_gate','UPDATE') AS gate_write_denied,
        row_security_active('boardly_mcq.mcqs') AS rls_active,
        (SELECT state FROM boardly_mcq.storage_gate WHERE singleton=true) AS state,
        (SELECT provider FROM boardly_mcq.storage_gate WHERE singleton=true) AS provider
        FROM pg_roles WHERE rolname=current_user`);
      const r=rows[0];
      if(rows.length!==1||r.restricted!==true||r.gate_write_denied!==true||r.rls_active!==true)throw new McqError(503,'Restricted storage connection not verified.');
      if(r.state==='staging'){
        await db.query(`DO $p$ BEGIN BEGIN
          INSERT INTO boardly_mcq.banks(id,name,university_slug) VALUES('ext-${this.provider}-staging-probe','Staging probe','probe');
          EXCEPTION WHEN insufficient_privilege THEN RETURN;
          END;
          RAISE EXCEPTION 'Staging unexpectedly allowed a runtime write';
          END $p$`);
      }
      return {connected:true,restricted:true,gateWriteDenied:true,rls:true,state:r.state,provider:r.provider,stagingWriteDenied:r.state==='staging'};
    })
  }
  async banks(excludeCanonical=false):Promise<Bank[]>{
    return this.connection.transaction(async db=>{
      await active(db,this.provider);
      const {rows}=await db.query('SELECT id,name,university_slug,question_count,version,created_at FROM boardly_mcq.banks '+(excludeCanonical?'WHERE canonical_university_id IS NULL ':'')+'ORDER BY name,id LIMIT 201');
      if(rows.length>200) throw new McqError(503,'External bank directory limit exceeded.');
      return rows.map(bankRow);
    })
  }
  async createBank(id:string,name:string,slug:string):Promise<Bank>{
    assertScope(this.provider,id);name=str(name,'Bank name',120);slug=str(slug,'University slug',80);
    if(!/^[a-z0-9][a-z0-9-]*$/.test(slug))throw new McqError(400,'University slug must use lower-case letters, numbers and hyphens.');
    return this.connection.transaction(async db=>{
      await active(db,this.provider);
      const {rows}=await db.query('SELECT id FROM boardly_mcq.banks LIMIT 200');
      if(rows.length>=200)throw new McqError(409,'Provider bank limit reached.');
      const r=await db.query('INSERT INTO boardly_mcq.banks(id,name,university_slug) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING',[id,name,slug]);
      if(r.rowCount!==1)throw new McqError(409,'This external bank already exists.');
      return readBank(db,id);
    })
  }
  async topics(id:string):Promise<{bank:Bank;topics:Topic[]}>{
    assertScope(this.provider,id);
    return this.connection.transaction(async db=>{
      await active(db,this.provider);const bank=await readBank(db,id);
      const r=await db.query('SELECT subject,topic,difficulty,question_count FROM boardly_mcq.topic_rollup WHERE bank_id=$1 ORDER BY subject,topic,difficulty LIMIT 5001',[id]);
      if(r.rows.length>5000)throw new McqError(503,'Too many topic groups.');
      return {bank,topics:r.rows.map(r=>({subject:String(r.subject),topic:String(r.topic),difficulty:r.difficulty as Difficulty,count:count(r.question_count)}))};
    })
  }
  async page(id:string,filters:Filters,limit:number,offset:number,random=false):Promise<BankPage>{
    assertScope(this.provider,id);
    if(!Number.isInteger(limit)||limit<1||limit>50||!Number.isInteger(offset)||offset<0||offset>100000)throw new McqError(400,'Invalid pagination.');
    return this.connection.transaction(async db=>{
      await active(db,this.provider); const bank=await readBank(db,id);
      const {values,where,rollupWhere}=filterSql(id,filters);
      // Only cache fixed chapter-study pages, not arbitrary search/offset probes.
      // Each unique committed version has immutable content; stale KV is harmless.
      const key=!random&&this.cache&&limit===24&&offset%24===0&&filters.subject&&filters.topic&&!filters.difficulty?await cacheKey(bank,filters,limit,offset):null;
      if(key&&this.cache){
        try{
          const hit=await this.cache.get(key,'json') as BankPage|null;
          if(hit&&hit.bank?.id===id&&hit.bank.version===bank.version&&hit.limit===limit&&hit.offset===offset&&Array.isArray(hit.questions)&&hit.questions.length<=limit){
            return {...hit,bank,questions:hit.questions.map(q=>pub(q as unknown as Row))};
          }
        }catch{/* KV is optional; source DB remains authoritative */}
      }
      const total=filters.subject||filters.topic||filters.difficulty
        ? count((await db.query('SELECT COALESCE(SUM(question_count),0) AS cnt FROM boardly_mcq.topic_rollup WHERE '+rollupWhere,values)).rows[0]?.cnt)
        : bank.question_count;
      // Randomize indexed IDs only. No answer keys or full text in the random sort.
      const sql=random
        ? `SELECT ${PUBLIC_COLS} FROM boardly_mcq.mcqs WHERE id IN (SELECT id FROM boardly_mcq.mcqs WHERE ${where} ORDER BY random() LIMIT $${values.length+1}) ORDER BY random()`
        : `SELECT ${PUBLIC_COLS} FROM boardly_mcq.mcqs WHERE ${where} ORDER BY created_at DESC,id ASC LIMIT $${values.length+1} OFFSET $${values.length+2}`;
      const r=await db.query(sql,[...values,limit,...(random?[]:[offset])]);
      const payload={bank,questions:r.rows.map(pub),total,limit,offset:random?0:offset,hasMore:!random&&offset+r.rows.length<total};
      if(key&&this.cache&&payload.questions.length){try{await this.cache.put(key,JSON.stringify(payload),{expirationTtl:600})}catch{/* non-authoritative */}}
      return payload;
    })
  }
  async importChunk(id:string,batch:string,offset:number,raw:unknown[]){
    assertScope(this.provider,id);
    if(!/^[a-z0-9-]{8,80}$/.test(batch)||!Number.isInteger(offset)||offset<0||offset>1000000||raw.length<1||raw.length>100)throw new McqError(400,'Invalid import batch/chunk.');
    const parsed=raw.map(parseMcq);
    const entries=await Promise.all(parsed.map(async(q,i)=>({id:await questionId(this.provider,id,batch,offset+i),...q})));
    return this.connection.transaction(async db=>{
      await active(db,this.provider); await readBank(db,id);
      // Bank row lock serializes mutations and prevents conflicting retry/import counts.
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[id]);
      // JSON-to-recordset parameter avoids SQL interpolation and hundreds of round trips.
      const result=await db.query(`INSERT INTO boardly_mcq.mcqs(id,university_id,university_slug,import_batch_id,subject,topic,question,option_a,option_b,option_c,option_d,correct_answer,explanation,difficulty)
        SELECT q.id,b.id,b.university_slug,$2,q.subject,q.topic,q.question,q.option_a,q.option_b,q.option_c,q.option_d,q.correct_answer,q.explanation,q.difficulty
        FROM jsonb_to_recordset($3::jsonb) AS q(id text,subject text,topic text,question text,option_a text,option_b text,option_c text,option_d text,correct_answer text,explanation text,difficulty text)
        CROSS JOIN boardly_mcq.banks b WHERE b.id=$1 ON CONFLICT(id) DO NOTHING`,[id,batch,JSON.stringify(entries)]);
      const existing=await db.query('SELECT '+FULL_COLS+' FROM boardly_mcq.mcqs WHERE university_id=$1 AND id=ANY($2::text[])',[id,entries.map(q=>q.id)]);
      const byId=new Map(existing.rows.map(r=>[String(r.id),full(r)]));
      for(const expected of entries){
        const saved=byId.get(expected.id);
        if(!saved||Object.entries(expected).some(([k,v])=>saved[k as keyof Question]!==v)){
          throw new McqError(409,'Import retry conflicts with an existing question. Use a new batch only for new rows.');
        }
      }
      return {inserted:result.rowCount,alreadyPresent:entries.length-result.rowCount,bank:await readBank(db,id)};
    })
  }
  async grade(id:string,answers:Array<{id:string;selected:number|null}>){
    assertScope(this.provider,id);
    if(answers.length<1||answers.length>50||answers.some(a=>!a||typeof a.id!=='string')||new Set(answers.map(a=>a.id)).size!==answers.length)throw new McqError(400,'Invalid answer batch.');
    for(const a of answers)if(providerForQuestion(a.id)!==this.provider||(a.selected!==null&&(!Number.isInteger(a.selected)||a.selected<0||a.selected>3)))throw new McqError(400,'Invalid answer.');
    return this.connection.transaction(async db=>{
      await active(db,this.provider);await readBank(db,id);
      const r=await db.query('SELECT id,correct_answer,explanation FROM boardly_mcq.mcqs WHERE university_id=$1 AND id=ANY($2::text[])',[id,answers.map(a=>a.id)]);
      if(r.rows.length!==answers.length)throw new McqError(409,'Question set changed. Reload before checking answers.');
      const byId=new Map(r.rows.map(r=>[String(r.id),r]));
      return answers.map(a=>{
        const q=byId.get(a.id)!;const correctIndex='ABCD'.indexOf(String(q.correct_answer));
        return {id:a.id,selected:a.selected,correctIndex,isCorrect:a.selected===correctIndex,explanation:String(q.explanation||'')};
      });
    })
  }
  async adminQuestion(bank:string,id:string):Promise<Question>{
    assertScope(this.provider,bank);if(providerForQuestion(id)!==this.provider)throw new McqError(400,'Wrong provider.');
    return this.connection.transaction(async db=>{
      await active(db,this.provider);const {rows}=await db.query('SELECT '+FULL_COLS+' FROM boardly_mcq.mcqs WHERE university_id=$1 AND id=$2',[bank,id]);
      if(rows.length!==1)throw new McqError(404,'Question not found.');
      return full(rows[0]);
    })
  }
  async editQuestion(bank:string,id:string,raw:unknown):Promise<Question>{
    assertScope(this.provider,bank);if(providerForQuestion(id)!==this.provider)throw new McqError(400,'Wrong provider.');
    const q=parseMcq(raw);
    return this.connection.transaction(async db=>{
      await active(db,this.provider);
      const r=await db.query(`UPDATE boardly_mcq.mcqs SET subject=$3,topic=$4,question=$5,option_a=$6,option_b=$7,option_c=$8,option_d=$9,correct_answer=$10,explanation=$11,difficulty=$12,updated_at=now()
        WHERE university_id=$1 AND id=$2 RETURNING ${FULL_COLS}`,[bank,id,q.subject,q.topic,q.question,q.option_a,q.option_b,q.option_c,q.option_d,q.correct_answer,q.explanation,q.difficulty]);
      if(r.rows.length!==1)throw new McqError(404,'Question not found.');
      return full(r.rows[0]);
    })
  }
  async report(bank:string,id:string,reason:string,comment:string){
    assertScope(this.provider,bank);if(providerForQuestion(id)!==this.provider)throw new McqError(400,'Wrong provider.');reason=str(reason,'Reason',120);comment=str(comment,'Comment',2000,true);
    return this.connection.transaction(async db=>{
      await active(db,this.provider);const rid='ext-'+this.provider+'-report-'+uuid();
      const r=await db.query('INSERT INTO boardly_mcq.reports(id,mcq_id,bank_id,reason,comment) SELECT $3,id,university_id,$4,$5 FROM boardly_mcq.mcqs WHERE university_id=$1 AND id=$2',[bank,id,rid,reason,comment]);
      if(r.rowCount!==1)throw new McqError(404,'Question not found.');return rid;
    })
  }
  async reports(bank:string){
    assertScope(this.provider,bank);
    return this.connection.transaction(async db=>{
      await active(db,this.provider);
      return (await db.query('SELECT id,mcq_id,reason,comment,status,created_at FROM boardly_mcq.reports WHERE bank_id=$1 ORDER BY created_at DESC LIMIT 100',[bank])).rows;
    })
  }
  async resolveReport(bank:string,id:string,status:string){
    assertScope(this.provider,bank);if(!['resolved','dismissed','open'].includes(status))throw new McqError(400,'Invalid report status.');
    return this.connection.transaction(async db=>{
      await active(db,this.provider);
      const r=await db.query('UPDATE boardly_mcq.reports SET status=$3 WHERE bank_id=$1 AND id=$2',[bank,id,status]);
      if(r.rowCount!==1)throw new McqError(404,'Report not found.');
    })
  }
}

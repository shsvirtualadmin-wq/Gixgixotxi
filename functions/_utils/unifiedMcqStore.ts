import {TidbMcqStore,createTidbConnection,tidbEnabled,type TidbMcqEnv,type TidbConnection} from './tidbMcqStore';
import {ConvexMcqStore,createConvexTransport,convexEnabled,type ConvexMcqEnv,type ConvexTransport} from './convexMcqStore';
import {AppwriteMcqStore,createAppwriteConnection,appwriteEnabled,type AppwriteMcqEnv,type AppwriteRest} from './appwriteMcqStore';
import {TursoMcqStore,createTursoConnection,tursoEnabled,type TursoMcqEnv,type TursoConnection} from './tursoMcqStore';
import { active, createPgConnection, McqError, parseMcq, type McqBinding, type PgConnection, type PgSession, type Provider, type QuestionInput } from './externalMcqStore';
import type { D1McqRow, D1UniversityRow } from '../../src/constants/d1Universities';
type UnifiedPgProvider=Provider|'aiven';
export type ExtraProvider='convex'|'appwrite'|'tidb';
export type UnifiedProvider=UnifiedPgProvider|'turso'|ExtraProvider;
export type Source='d1'|UnifiedProvider;
export interface UnifiedEnv extends TursoMcqEnv,ConvexMcqEnv,AppwriteMcqEnv,TidbMcqEnv { MCQ_TIDB_IMPORT_MONTHLY_CAP?:string; MCQ_CONVEX_IMPORT_MONTHLY_CAP?:string; MCQ_APPWRITE_IMPORT_MONTHLY_CAP?:string; MCQ_UNIFIED?:string; MCQ_NEON_HYPERDRIVE?:McqBinding; MCQ_SUPABASE_HYPERDRIVE?:McqBinding; MCQ_AIVEN_HYPERDRIVE?:McqBinding; MCQ_AIVEN_ENABLED?:string; MCQ_AIVEN_PREFLIGHT?:string; MCQ_D1_IMPORT_DAILY_CAP?:string; MCQ_D1_IMPORT_PAUSE_UNTIL?:string }
export type Identity=Pick<D1UniversityRow,'id'|'slug'|'name'>;
export type Group={university_id:string;subject:string;topic:string;difficulty:string;question_count:number;missing_count:number;last_at:string};
export type IndexedRow={index:number;input:QuestionInput};
export type Filter={universityId?:string;subject?:string;topic?:string;difficulty?:string;search?:string;exact?:boolean};
export const unifiedEnabled=(env:UnifiedEnv)=>env.MCQ_UNIFIED==='1';
export const providerOf=(id:string)=>/^ext-(neon|supabase|turso|aiven|convex|appwrite|tidb)-q-[0-9a-f]{32}$/.exec(id)?.[1] as UnifiedProvider|undefined;
async function hash(value:unknown){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))).map(x=>x.toString(16).padStart(2,'0')).join('')}
export async function canonicalBankId(p:UnifiedPgProvider,id:string){return 'ext-'+p+'-u-'+(await hash(['boardly-university-v1',id])).slice(0,32)}
const extId=async(p:UnifiedPgProvider,uni:string,batch:string,index:number)=>'ext-'+p+'-q-'+(await hash(['boardly-unified-v1',uni,batch,index])).slice(0,32);
export function distribute(indices:number[],d1Budget:number,fourth=false,fifth=false):Source[]{
 let remaining=Math.max(0,d1Budget);
 return indices.map(i=>{
   // Every 5 items: D1, Neon, Supabase, Neon, Supabase. D1's
   // declined slots alternate between the two PG providers.
   const slot=i%5;if(slot===0){if(remaining>0){remaining--;return 'd1'}return fifth?(['neon','supabase','turso','aiven'] as const)[Math.floor(i/5)%4]:Math.floor(i/5)%2?'supabase':'neon'}
   if(fifth)return (['neon','supabase','turso','aiven'] as const)[slot-1];
   if(fourth)return slot===1?'neon':slot===2?'supabase':'turso';
   return slot%2?'neon':'supabase';
 });
}
const sources:readonly Source[]=['d1','neon','supabase','turso','aiven','convex','appwrite','tidb'];
const extraProviders:readonly ExtraProvider[]=['convex','appwrite','tidb'];
// Small pilot providers: protect their free bandwidth/size limits. These caps count
// immutable reservations, even after deletion or failed import. No quota is reset
// by retries or changing flags. Keep routes readable after allocation is paused.
export const EXTRA_MONTHLY_CAP=500, EXTRA_LIFETIME_CAP=2500, EXTRA_ROW_BYTES=8192;
export function monthlyAllocationCap(value:string|undefined):number {
 if(value===undefined)return EXTRA_MONTHLY_CAP;
 if(!/^\d+$/.test(value))return 0;
 const n=Number(value);return Number.isSafeInteger(n)?Math.min(n,EXTRA_MONTHLY_CAP):0;
}
export function allocateExtra(base:Source[],rows:IndexedRow[],remaining:Partial<Record<ExtraProvider,number>>):Source[]{
 const budget={convex:Math.max(0,remaining.convex||0),appwrite:Math.max(0,remaining.appwrite||0),tidb:Math.max(0,remaining.tidb||0)};
 return base.map((dst,i)=>{
   if(dst==='d1')return dst; // never change D1 quota or historical five-source balance without the new pilot slot
   const index=rows[i].index%20,p=index===1?'convex':index===12?'appwrite':index===7?'tidb':undefined;
   if(!p||budget[p]<=0||new TextEncoder().encode(JSON.stringify(rows[i].input)).byteLength>EXTRA_ROW_BYTES)return dst;
   budget[p]--;return p;
 });
}
export function weightedDraw(totals:number[],limit:number,random=Math.random):number[]{
 const remain=totals.map(n=>Math.max(0,n)), out=remain.map(()=>0);
 for(let i=0;i<limit;i++){
   const sum=remain.reduce((a,b)=>a+b,0);if(sum<=0)break;
   let pick=Math.floor(random()*sum);
   for(let j=0;j<remain.length;j++){if(pick<remain[j]){remain[j]--;out[j]++;break}pick-=remain[j]}
 }
 return out;
}
/** Source-block pagination is stable and bounded, even on deep pages. */
export function pageSlices(totals:number[],limit:number,offset:number){
 return totals.map(total=>{const start=Math.min(total,Math.max(0,offset));const take=Math.min(limit,total-start);offset=Math.max(0,offset-total);limit-=take;return {limit:take,offset:start}});
}
function positive(v:unknown):number {const n=Number(v);if(!Number.isSafeInteger(n)||n<0)throw new McqError(503,'Question counts unavailable.');return n}
function stringDate(v:unknown){return v instanceof Date?v.toISOString():String(v??'')}
function toRow(r:any):D1McqRow{
 return {id:String(r.id),university_id:String(r.canonical_university_id),university_slug:String(r.university_slug||''),import_batch_id:String(r.import_batch_id||''),
 subject:String(r.subject),topic:String(r.topic),question:String(r.question),option_a:String(r.option_a),option_b:String(r.option_b),option_c:String(r.option_c),option_d:String(r.option_d),
 correct_answer:r.correct_answer,explanation:String(r.explanation||''),difficulty:r.difficulty,created_at:stringDate(r.created_at)}
}
const cols='m.id,b.canonical_university_id,m.university_slug,m.import_batch_id,m.subject,m.topic,m.question,m.option_a,m.option_b,m.option_c,m.option_d,m.correct_answer,m.explanation,m.difficulty,m.created_at';
function conditions(f:Filter){
 const values:unknown[]=[], where=['b.canonical_university_id IS NOT NULL'];
 const add=(col:string,value:string,exact:boolean)=>{values.push(value);where.push(exact?col+'=$'+values.length:'LOWER('+col+')=LOWER($'+values.length+')')};
 if(f.universityId)add('b.canonical_university_id',f.universityId,true);
 if(f.subject)add('m.subject',f.subject,!!f.exact);
 if(f.topic)add('m.topic',f.topic,!!f.exact);
 if(f.difficulty)add('m.difficulty',f.difficulty,false);
 if(f.search){values.push('%'+f.search+'%');const p='$'+values.length;where.push('('+['question','option_a','option_b','option_c','option_d','topic'].map(c=>'m.'+c+' ILIKE '+p).join(' OR ')+')')}
 return {values,where:where.join(' AND ')};
}
function matches(g:Group,f:Filter){return (!f.universityId||g.university_id===f.universityId)&&(!f.subject||(f.exact?g.subject===f.subject:g.subject.toLowerCase()===f.subject.toLowerCase()))&&(!f.topic||(f.exact?g.topic===f.topic:g.topic.toLowerCase()===f.topic.toLowerCase()))&&(!f.difficulty||g.difficulty.toLowerCase()===f.difficulty.toLowerCase())}
type Snapshot={groups:Group[];until:number};
const summaries=new Map<UnifiedProvider,Snapshot>();
export function clearUnifiedSummary(){summaries.clear()}
export class UnifiedPg {
 constructor(readonly env:UnifiedEnv,readonly override?:Partial<Record<UnifiedPgProvider,PgConnection>>,readonly tursoOverride?:TursoConnection,readonly extraOverride?:{convex?:ConvexTransport;appwrite?:AppwriteRest;tidb?:TidbConnection}){}
 private providers():UnifiedProvider[]{return [...(['neon','supabase'] as const),...(tursoEnabled(this.env)?['turso' as const]:[]),...(this.env.MCQ_AIVEN_ENABLED==='1'?['aiven' as const]:[]),...(convexEnabled(this.env)?['convex' as const]:[]),...(appwriteEnabled(this.env)?['appwrite' as const]:[]),...(tidbEnabled(this.env)?['tidb' as const]:[])]}
 private turso(){if(!tursoEnabled(this.env))throw new McqError(503,'Turso storage is not enabled. Retry the same request after it returns.');return new TursoMcqStore(this.tursoOverride||createTursoConnection(this.env))}
 private nonPg(p:Exclude<UnifiedProvider,UnifiedPgProvider>){
   if(p==='turso')return this.turso();
   if(p==='convex'){if(!convexEnabled(this.env))throw new McqError(503,'Convex storage unavailable.');return new ConvexMcqStore(this.extraOverride?.convex||createConvexTransport(this.env))}
   if(p==='tidb'){if(!tidbEnabled(this.env))throw new McqError(503,'TiDB storage unavailable.');return new TidbMcqStore(this.extraOverride?.tidb||createTidbConnection(this.env))}
   if(!appwriteEnabled(this.env))throw new McqError(503,'Appwrite storage unavailable.');return new AppwriteMcqStore(this.extraOverride?.appwrite||createAppwriteConnection(this.env));
 }
 private requested(ids:string[]){
   const providers=this.providers();
   for(const id of ids){const p=providerOf(id);if(p&&!providers.includes(p))throw new McqError(503,p==='turso'?'Turso storage unavailable.':p==='aiven'?'Aiven storage unavailable.':p==='convex'?'Convex storage unavailable.':p==='tidb'?'TiDB storage unavailable.':'Appwrite storage unavailable.');}
   return providers;
 }
 private validateMutation(ids:string[]){
   const list=new Set(ids);
   for(const p of extraProviders)if([...list].filter(id=>providerOf(id)===p).length>100)throw new McqError(400,'Select at most 100 '+p+' questions per operation.');
   return this.requested(ids); // validate all limits and configured providers before launching any mutation
 }
 private connection(p:UnifiedPgProvider){if(p==='aiven'&&this.env.MCQ_AIVEN_ENABLED!=='1')throw new McqError(503,'Aiven storage unavailable.');const override=this.override?.[p];if(override)return override;const b=p==='neon'?this.env.MCQ_NEON_HYPERDRIVE:p==='supabase'?this.env.MCQ_SUPABASE_HYPERDRIVE:this.env.MCQ_AIVEN_HYPERDRIVE;if(!b?.connectionString)throw new McqError(503,p+' is not connected.');return createPgConnection(b)}
 private async run<T>(p:UnifiedPgProvider,f:(db:PgSession)=>Promise<T>){try{return await this.connection(p).transaction(async db=>{await active(db,p);return f(db)})}catch(e){if(e instanceof McqError)throw e;throw new McqError(503,p+' question storage temporarily unavailable. Retry the same import or request.');}}
 async groups(p:UnifiedProvider,fresh=false):Promise<Group[]>{
   const cache=!this.override&&!this.tursoOverride&&!this.extraOverride&&!fresh?summaries.get(p):undefined;if(cache&&cache.until>Date.now())return cache.groups;
   const groups=(p==='turso'||p==='convex'||p==='appwrite'||p==='tidb')?await this.nonPg(p).groups():await this.run(p,async db=>{
     const {rows}=await db.query(`SELECT b.canonical_university_id,t.subject,t.topic,t.difficulty,t.question_count,t.missing_count,b.updated_at FROM boardly_mcq.topic_rollup t JOIN boardly_mcq.banks b ON b.id=t.bank_id WHERE b.canonical_university_id IS NOT NULL LIMIT 20001`);
     if(rows.length>20000)throw new McqError(503,'Summary limit exceeded.');
     return rows.map(r=>({university_id:String(r.canonical_university_id),subject:String(r.subject),topic:String(r.topic),difficulty:String(r.difficulty),question_count:positive(r.question_count),missing_count:positive(r.missing_count),last_at:stringDate(r.updated_at)}))
   });if(!this.override&&!this.tursoOverride&&!this.extraOverride)summaries.set(p,{groups,until:Date.now()+45_000});return groups;
 }
 async summary(fresh=false){const providers=this.providers();const out=await Promise.allSettled(providers.map(p=>this.groups(p,fresh)));return {complete:out.every(r=>r.status==='fulfilled'),groups:out.flatMap(r=>r.status==='fulfilled'?r.value:[]),available:providers.filter((_,i)=>out[i].status==='fulfilled')}}
 async counts(f:Filter,fresh=false){
   return Promise.all(this.providers().map(async p=>{
     try{
       if(!f.search){const groups=await this.groups(p,fresh);return {provider:p,total:groups.filter(g=>matches(g,f)).reduce((a,g)=>a+g.question_count,0),available:true}}
       const c=conditions(f);const n=(p==='turso'||p==='convex'||p==='appwrite'||p==='tidb')?await this.nonPg(p).searchCount(f):await this.run(p,async db=>positive((await db.query('SELECT COUNT(*) AS n FROM boardly_mcq.mcqs m JOIN boardly_mcq.banks b ON b.id=m.university_id WHERE '+c.where,c.values)).rows[0]?.n));
       return {provider:p,total:n,available:true}
     }catch{return {provider:p,total:0,available:false}}
   }));
 }
 async rows(p:UnifiedProvider,f:Filter,limit:number,offset:number,random=false):Promise<D1McqRow[]>{
   if(limit<=0)return [];if(limit>2000||offset<0||!Number.isSafeInteger(offset))throw new McqError(400,'Invalid pagination.');
   if(p==='turso'||p==='convex'||p==='appwrite'||p==='tidb')return this.nonPg(p).rows(f,limit,offset,random);
   const c=conditions(f), n=c.values.length;
   return this.run(p,async db=>{
     const order=random?'ORDER BY random()':'ORDER BY m.created_at DESC,m.id ASC';
     const {rows}=await db.query('SELECT '+cols+' FROM boardly_mcq.mcqs m JOIN boardly_mcq.banks b ON b.id=m.university_id WHERE '+c.where+' '+order+' LIMIT $'+(n+1)+' OFFSET $'+(n+2),[...c.values,limit,random?0:offset]);
     return rows.map(toRow)
   })
 }
 async byIds(ids:string[]):Promise<D1McqRow[]>{
   const lists=await Promise.all(this.requested(ids).map(p=>{const selected=ids.filter(id=>providerOf(id)===p);if(!selected.length)return Promise.resolve([]);if(p==='turso'||p==='convex'||p==='appwrite'||p==='tidb')return this.nonPg(p).byIds(selected);return this.run(p,async db=>(await db.query('SELECT '+cols+' FROM boardly_mcq.mcqs m JOIN boardly_mcq.banks b ON b.id=m.university_id WHERE b.canonical_university_id IS NOT NULL AND m.id=ANY($1::text[])',[selected])).rows.map(toRow))}));return lists.flat()
 }
 async reserve(uni:Identity,batch:string,offset:number,raw:IndexedRow[]):Promise<Source[]>{
   if(!/^[a-z0-9-]{8,80}$/.test(batch)||!Number.isSafeInteger(offset)||offset<0||offset>10_000_000||raw.length>100)throw new McqError(400,'Invalid unified import batch.');
   const digest=await hash([uni.id,raw]), day=new Date().toISOString().slice(0,10);
   const cap=this.env.MCQ_D1_IMPORT_PAUSE_UNTIL&&day<this.env.MCQ_D1_IMPORT_PAUSE_UNTIL?0:Math.min(2000,Math.max(0,Number(this.env.MCQ_D1_IMPORT_DAILY_CAP)||0));
   return this.run('neon',async db=>{
     // Serializes reservations, not inserts. Never change a committed plan.
     await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['boardly-unified-import-v1']);
     const prior=(await db.query('SELECT university_id,payload_hash,destinations FROM boardly_mcq.unified_import_chunks WHERE batch_id=$1 AND row_offset=$2',[batch,offset])).rows[0];
     if(prior){if(prior.university_id!==uni.id||prior.payload_hash!==digest||!Array.isArray(prior.destinations)||prior.destinations.length!==raw.length||prior.destinations.some(v=>!sources.includes(String(v) as Source)))throw new McqError(409,'Import changed after its plan was saved. Resume with the original rows.');return prior.destinations as Source[]}
     await db.query('INSERT INTO boardly_mcq.unified_import_daily(utc_day,d1_reserved) VALUES($1,0) ON CONFLICT DO NOTHING',[day]);
     const reserved=positive((await db.query('SELECT d1_reserved FROM boardly_mcq.unified_import_daily WHERE utc_day=$1 FOR UPDATE',[day])).rows[0]?.d1_reserved);
     const base=distribute(raw.map(r=>r.index),cap-reserved,tursoEnabled(this.env),tursoEnabled(this.env)&&this.env.MCQ_AIVEN_ENABLED==='1');
     const caps={convex:convexEnabled(this.env)?monthlyAllocationCap(this.env.MCQ_CONVEX_IMPORT_MONTHLY_CAP):0,appwrite:appwriteEnabled(this.env)?monthlyAllocationCap(this.env.MCQ_APPWRITE_IMPORT_MONTHLY_CAP):0,tidb:tidbEnabled(this.env)?monthlyAllocationCap(this.env.MCQ_TIDB_IMPORT_MONTHLY_CAP):0};
     let destinations=base;
     if(caps.convex||caps.appwrite||caps.tidb){
       // Reuse durable manifests: count exact reserved destinations with no migration or new D1 reads.
       // Advisory lock already serializes all reservations; old allocations and failed writes still count.
       const month=day.slice(0,7)+'-01T00:00:00.000Z';
       const {rows}=await db.query(`SELECT x.provider,
         COUNT(*) AS lifetime_reserved,COUNT(*) FILTER(WHERE c.created_at >= $1::timestamptz) AS month_reserved
         FROM boardly_mcq.unified_import_chunks c CROSS JOIN LATERAL jsonb_array_elements_text(c.destinations) x(provider)
         WHERE (c.destinations ? 'convex' OR c.destinations ? 'appwrite' OR c.destinations ? 'tidb') AND x.provider IN ('convex','appwrite','tidb')
         GROUP BY x.provider`,[month]);
       const left=Object.fromEntries(extraProviders.map(p=>{const previous=rows.find(r=>r.provider===p);return [p,Math.max(0,Math.min(caps[p]-positive(previous?.month_reserved??0),EXTRA_LIFETIME_CAP-positive(previous?.lifetime_reserved??0)))]})) as Record<ExtraProvider,number>;
       destinations=allocateExtra(base,raw,left);
     }
     await db.query('UPDATE boardly_mcq.unified_import_daily SET d1_reserved=d1_reserved+$2 WHERE utc_day=$1',[day,destinations.filter(d=>d==='d1').length]);
     await db.query('INSERT INTO boardly_mcq.unified_import_chunks(batch_id,row_offset,university_id,payload_hash,destinations) VALUES($1,$2,$3,$4,$5::jsonb)',[batch,offset,uni.id,digest,JSON.stringify(destinations)]);
     return destinations;
   })
 }
 validateImportPlan(destinations:Source[]){
   const providers=this.providers();
   if(destinations.some(p=>p!=='d1'&&!providers.includes(p)))throw new McqError(503,'A saved import provider is disabled. Resume this same batch after it returns.');
 }
 private async ensureBank(db:PgSession,p:UnifiedPgProvider,uni:Identity){
   const found=(await db.query('SELECT id FROM boardly_mcq.banks WHERE canonical_university_id=$1',[uni.id])).rows[0];if(found)return String(found.id);
   const id=await canonicalBankId(p,uni.id);
   await db.query('INSERT INTO boardly_mcq.banks(id,name,university_slug,canonical_university_id) VALUES($1,$2,$3,$4) ON CONFLICT(canonical_university_id) DO NOTHING',[id,uni.name,uni.slug,uni.id]);
   const stored=(await db.query('SELECT id FROM boardly_mcq.banks WHERE canonical_university_id=$1',[uni.id])).rows[0];if(!stored)throw new McqError(503,'Bank creation could not be confirmed.');return String(stored.id)
 }
 async importRows(p:UnifiedProvider,uni:Identity,batch:string,raw:IndexedRow[]){
   if(raw.length===0)return;
   if(p==='turso'||p==='convex'||p==='appwrite'||p==='tidb'){await this.nonPg(p).importRows(uni,batch,raw);clearUnifiedSummary();return;}
   const entries=await Promise.all(raw.map(async r=>({id:await extId(p,uni.id,batch,r.index),...parseMcq(r.input)})));
   await this.run(p,async db=>{
     const id=await this.ensureBank(db,p,uni);
     await db.query(`INSERT INTO boardly_mcq.mcqs(id,university_id,university_slug,import_batch_id,subject,topic,question,option_a,option_b,option_c,option_d,correct_answer,explanation,difficulty)
     SELECT q.id,$1,$2,$3,q.subject,q.topic,q.question,q.option_a,q.option_b,q.option_c,q.option_d,q.correct_answer,q.explanation,q.difficulty FROM jsonb_to_recordset($4::jsonb) q(id text,subject text,topic text,question text,option_a text,option_b text,option_c text,option_d text,correct_answer text,explanation text,difficulty text) ON CONFLICT(id) DO NOTHING`,[id,uni.slug,batch,JSON.stringify(entries)]);
     const found=(await db.query('SELECT '+cols+' FROM boardly_mcq.mcqs m JOIN boardly_mcq.banks b ON b.id=m.university_id WHERE b.canonical_university_id=$1 AND m.id=ANY($2::text[])',[uni.id,entries.map(e=>e.id)])).rows.map(toRow);
     for(const e of entries){const row=found.find(f=>f.id===e.id);if(!row||Object.entries(e).some(([k,v])=>(row as any)[k]!==v))throw new McqError(409,'Existing question conflicts with this import retry.')}
   });clearUnifiedSummary();
 }
 async edit(id:string,uni:Identity,input:QuestionInput){
   const p=providerOf(id);if(!p)throw new McqError(400,'Invalid external question.');
   if(p==='turso'||p==='convex'||p==='appwrite'||p==='tidb'){const result=await this.nonPg(p).edit(id,uni,input);clearUnifiedSummary();return result;}
   const q=parseMcq(input);await this.run(p,async db=>{
     const target=await this.ensureBank(db,p,uni);
     const r=await db.query(`UPDATE boardly_mcq.mcqs m SET university_id=$2,university_slug=$3,subject=$4,topic=$5,question=$6,option_a=$7,option_b=$8,option_c=$9,option_d=$10,correct_answer=$11,explanation=$12,difficulty=$13,updated_at=now()
       WHERE m.id=$1 AND EXISTS(SELECT 1 FROM boardly_mcq.banks b WHERE b.id=m.university_id AND b.canonical_university_id IS NOT NULL)`,[id,target,uni.slug,q.subject,q.topic,q.question,q.option_a,q.option_b,q.option_c,q.option_d,q.correct_answer,q.explanation,q.difficulty]);if(r.rowCount!==1)throw new McqError(404,'Question not found.');
   });clearUnifiedSummary();return (await this.byIds([id]))[0]
 }
 async moveIds(ids:string[],uni:Identity){
   await Promise.all(this.validateMutation(ids).map(p=>{const list=[...new Set(ids.filter(id=>providerOf(id)===p))];if(!list.length)return Promise.resolve();if(p==='turso'||p==='convex'||p==='appwrite'||p==='tidb')return this.nonPg(p).moveIds(list,uni);return this.run(p,async db=>{
     const target=await this.ensureBank(db,p,uni);
     const r=await db.query('UPDATE boardly_mcq.mcqs m SET university_id=$2,university_slug=$3,updated_at=now() WHERE m.id=ANY($1::text[]) AND EXISTS(SELECT 1 FROM boardly_mcq.banks b WHERE b.id=m.university_id AND b.canonical_university_id IS NOT NULL)',[list,target,uni.slug]);
     if(r.rowCount!==new Set(list).size)throw new McqError(409,'Some selected questions were not found.');
   })}));clearUnifiedSummary()
 }
 async deleteIds(ids:string[]){
   await Promise.all(this.validateMutation(ids).map(p=>{const list=[...new Set(ids.filter(id=>providerOf(id)===p))];if(!list.length)return Promise.resolve();if(p==='turso'||p==='convex'||p==='appwrite'||p==='tidb')return this.nonPg(p).deleteIds(list);return this.run(p,async db=>{await db.query('DELETE FROM boardly_mcq.mcqs m USING boardly_mcq.banks b WHERE b.id=m.university_id AND b.canonical_university_id IS NOT NULL AND m.id=ANY($1::text[])',[list])})}));clearUnifiedSummary()
 }
}

/** Confirm this dedicated staging connection is restricted and cannot write before activation. */
export async function aivenPreflight(env:UnifiedEnv):Promise<boolean>{
 if(env.MCQ_AIVEN_PREFLIGHT!=='1'||!env.MCQ_AIVEN_HYPERDRIVE?.connectionString)return false;
 try{
   return await createPgConnection(env.MCQ_AIVEN_HYPERDRIVE).transaction(async db=>{
     const {rows}=await db.query(`SELECT state,provider,
       current_user='boardly_mcq_runtime' AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls
       AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=pg_roles.oid)
       AND NOT has_table_privilege(current_user,'boardly_mcq.storage_gate','UPDATE')
       AND row_security_active('boardly_mcq.mcqs') AS restricted
       FROM boardly_mcq.storage_gate CROSS JOIN pg_roles WHERE singleton=true AND rolname=current_user`);
     if(rows.length!==1||rows[0].restricted!==true||rows[0].state!=='staging'||rows[0].provider!=='aiven')return false;
     await db.query(`DO $probe$ BEGIN BEGIN
       INSERT INTO boardly_mcq.banks(id,name,university_slug) VALUES('ext-aiven-staging-probe','Staging probe','probe');
       EXCEPTION WHEN insufficient_privilege THEN RETURN; END;
       RAISE EXCEPTION 'Staging write unexpectedly permitted'; END $probe$`);
     return true;
   });
 }catch{return false}
}

import { requireAdmin, type TokenVerifierFn } from './adminRoleGate';
import { ExternalMcqStore, McqError, StagingStorageError, createPgConnection, providerForBank, providers, type Provider, type McqBinding, type McqKV, type PgConnection, type Difficulty } from './externalMcqStore';
import { resolveConfiguredAuthHmacSecret } from './authHmacSecret';
import { readStrictAdminSession } from './adminSessionStrict';
import { DEFAULT_FIREBASE_PROJECT_ID, verifyFirebaseIdToken, type RewardsEnv } from './firestoreRestAdmin';

export interface ExternalMcqEnv extends RewardsEnv {
  MCQ_EXTERNAL_PROVIDERS?: string;
  MCQ_UNIFIED?: string;
  MCQ_NEON_HYPERDRIVE?: McqBinding;
  MCQ_SUPABASE_HYPERDRIVE?: McqBinding;
  MCQ_CACHE?: McqKV;
}
type Context={env:ExternalMcqEnv;tokenVerifierOverride?:TokenVerifierFn; connectionOverride?:Partial<Record<Provider,PgConnection>>};
function json(body:unknown,status=200){return Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})}
function enabled(env:ExternalMcqEnv):Provider[]{
  return providers.filter(p=>String(env.MCQ_EXTERNAL_PROVIDERS||'').split(',').map(x=>x.trim()).includes(p));
}
function store(ctx:Context,p:Provider,probe=false){
  if(!probe&&!enabled(ctx.env).includes(p))throw new McqError(503,'Storage provider is not enabled.');
  const binding=p==='neon'?ctx.env.MCQ_NEON_HYPERDRIVE:ctx.env.MCQ_SUPABASE_HYPERDRIVE;
  const connection=ctx.connectionOverride?.[p]||(binding?.connectionString?createPgConnection(binding):null);
  if(!connection)throw new McqError(503,'Storage provider is not connected.');
  return new ExternalMcqStore(p,connection,ctx.env.MCQ_CACHE);
}
function readProvider(value:unknown):Provider{
  if(value==='neon'||value==='supabase')return value;throw new McqError(400,'Choose Neon or Supabase.');
}
async function admin(req:Request,ctx:Context,mutation:boolean){
  if(mutation&&req.headers.get('Origin')!==new URL(req.url).origin)throw new McqError(403,'Invalid request origin.');
  const gate=await requireAdmin({request:req,env:ctx.env,tokenVerifierOverride:ctx.tokenVerifierOverride});
  if(!gate.ok)return gate.blockedResponse||json({success:false,error:'Forbidden'},403);
  // Match the existing strict session checks, not simply Firebase claim presence.
  // Test injection uses the same verifier but still exercises strict session logic.
  const token=ctx.tokenVerifierOverride
    ?await ctx.tokenVerifierOverride(req.headers.get('Authorization'))
    :await verifyFirebaseIdToken(req.headers.get('Authorization'),ctx.env.FIREBASE_PROJECT_ID||ctx.env.VITE_FIREBASE_PROJECT_ID||DEFAULT_FIREBASE_PROJECT_ID,ctx.env);
  if(!token||!ctx.env.DB)throw new McqError(503,'Admin session unavailable.');
  const proof=await readStrictAdminSession(ctx.env.DB,token,req,resolveConfiguredAuthHmacSecret(ctx.env));
  if(proof.status!=='verified')throw new McqError(403,'Complete admin verification first.');
  return null;
}
// A staging-only, rollback-only check reports no records or credentials. Limit
// repeated probes per isolate; the preflight never opens the owner-controlled gate.
const stagingChecks=new Map<Provider,{until:number;result:Promise<boolean>}>();
function stagingVerified(ctx:Context,p:Provider){
  const cached=stagingChecks.get(p);
  if(cached&&cached.until>Date.now())return cached.result;
  const result=store(ctx,p,true).probe().then(v=>v.state==='staging'&&v.stagingWriteDenied===true).catch(()=>false);
  stagingChecks.set(p,{until:Date.now()+60_000,result});
  return result;
}
const buckets=new Map<string,{start:number;n:number}>();
function rate(req:Request,kind:string,limit:number){
  const key=kind+':'+(req.headers.get('CF-Connecting-IP')||'local');
  const now=Date.now();
  if(buckets.size>10000){for(const [k,v] of buckets){if(now-v.start>60000)buckets.delete(k)}}
  if(buckets.size>=10000&&!buckets.has(key))throw new McqError(429,'Please retry shortly.');
  const b=buckets.get(key)||{start:now,n:0};
  if(now-b.start>60000){b.start=now;b.n=0}
  b.n++;buckets.set(key,b);if(b.n>limit)throw new McqError(429,'Too many requests.');
}
async function body(req:Request):Promise<Record<string,any>>{
  const length=Number(req.headers.get('Content-Length')||0);
  if(length>1_500_000)throw new McqError(413,'Request too large.');
  // Bounded streaming aggregation also covers a missing content-length.
  const reader=req.body?.getReader();if(!reader)throw new McqError(400,'Request body required.');
  const decoder=new TextDecoder();let size=0,raw='';
  try{while(true){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>1_500_000)throw new McqError(413,'Request too large.');raw+=decoder.decode(next.value,{stream:true})}raw+=decoder.decode()}
  finally{await reader.cancel().catch(()=>{})}
  try{const parsed=JSON.parse(raw);if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error();return parsed}
  catch{throw new McqError(400,'Invalid request body.')}
}
function number(param:string|null, fallback:number){return param==null?fallback: /^\d+$/.test(param)?Number(param):NaN}
function filter(param:string|null,max:number){if(!param)return undefined;if(param.length>max)throw new McqError(400,'Filter is too long.');return param}
export async function handleExternalMcqRequest(req:Request,ctx:Context):Promise<Response>{
  const url=new URL(req.url), path=url.pathname.replace(/\/+$/,'').slice('/api/external-mcqs'.length)||'/';
  try{
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{'Cache-Control':'no-store','Allow':'GET,POST,PATCH,OPTIONS'}});
    if(path==='/admin/probe'&&req.method==='GET'){
      const denied=await admin(req,ctx,false);if(denied)return denied;
      return json({success:true,...await store(ctx,readProvider(url.searchParams.get('provider')),true).probe()});
    }
    if(path==='/directory'&&req.method==='GET'){
      rate(req,'dir',30);
      // Not mixed into existing D1 counts. Each configured provider reports success
      // or explicit unavailability independently; missing counts are null, never 0.
      const states=await Promise.all(enabled(ctx.env).map(async provider=>{
        try{const banks=await store(ctx,provider).banks(ctx.env.MCQ_UNIFIED==='1');return {provider,status:'available',banks,total:banks.reduce((n,b)=>n+b.question_count,0)}}
        catch(e){
          const preflight=e instanceof StagingStorageError ? await stagingVerified(ctx,provider):false;
          return {provider,status:'unavailable',banks:null,total:null,preflight:preflight?'passed':undefined};
        }
      }));
      const complete=states.every(s=>s.status==='available');
      return json({success:true,enabled:enabled(ctx.env).length>0,complete,providers:states,total:complete?states.reduce((n,s)=>n+(s.total??0),0):null});
    }
    if(path==='/admin/banks'&&req.method==='POST'){
      const denied=await admin(req,ctx,true);if(denied)return denied;
      const b=await body(req),p=readProvider(b.provider);
      if(typeof b.slug!=='string'||!/^[a-z0-9][a-z0-9-]{2,62}$/.test(b.slug))throw new McqError(400,'Invalid bank identifier.');
      if(/^u-[0-9a-f]{32}$/.test(b.slug))throw new McqError(400,'Reserved unified bank identifier.');
      const id='ext-'+p+'-'+b.slug;
      return json({success:true,bank:await store(ctx,p).createBank(id,b.name,b.university_slug)},201);
    }
    const match=/^\/(banks|admin\/banks)\/([^/]+)(?:\/(.+))?$/.exec(path);
    if(!match)return json({success:false,error:'Unknown external bank route.'},404);
    const isAdmin=match[1]==='admin/banks',id=decodeURIComponent(match[2]),action=match[3]||'',p=providerForBank(id);
    if(isAdmin){const denied=await admin(req,ctx,req.method!=='GET');if(denied)return denied}
    else rate(req,action==='report'?'report':'read',action==='report'?5:100);
    const db=store(ctx,p);
    if(!isAdmin&&req.method==='GET'&&action==='topics'){
      return json({success:true,...await db.topics(id)});
    }
    if(req.method==='GET'&&action==='questions'){
      const subject=filter(url.searchParams.get('subject'),120), topic=filter(url.searchParams.get('topic'),160);
      const difficulty=filter(url.searchParams.get('difficulty'),10) as Difficulty|undefined;
      if(difficulty&&!['easy','medium','hard'].includes(difficulty))throw new McqError(400,'Invalid difficulty.');
      const random=url.searchParams.get('random')==='1';
      return json({success:true,...await db.page(id,{subject,topic,difficulty},number(url.searchParams.get('limit'),24),random?0:number(url.searchParams.get('offset'),0),random)});
    }
    if(!isAdmin&&req.method==='POST'&&action==='grade'){
      const b=await body(req);
      if(!Array.isArray(b.answers))throw new McqError(400,'Answers are required.');
      return json({success:true,results:await db.grade(id,b.answers)});
    }
    if(!isAdmin&&req.method==='POST'&&action==='report'){
      const b=await body(req);
      return json({success:true,reportId:await db.report(id,b.id,b.reason,b.comment)},201);
    }
    if(isAdmin&&req.method==='POST'&&action==='import'){
      const b=await body(req);
      if(!Array.isArray(b.questions))throw new McqError(400,'Questions are required.');
      return json({success:true,...await db.importChunk(id,b.batch,b.offset,b.questions)},201);
    }
    if(isAdmin&&req.method==='GET'&&action==='reports')return json({success:true,reports:await db.reports(id)});
    if(isAdmin&&req.method==='PATCH'&&action.startsWith('reports/')){
      const b=await body(req);await db.resolveReport(id,decodeURIComponent(action.slice(8)),b.status);return json({success:true});
    }
    if(isAdmin&&action.startsWith('questions/')){
      const qId=decodeURIComponent(action.slice(10));
      if(req.method==='GET') return json({success:true,question:await db.adminQuestion(id,qId)});
      if(req.method==='PATCH') return json({success:true,question:await db.editQuestion(id,qId,await body(req))});
    }
    return json({success:false,error:'Unsupported external bank action.'},404);
  }catch(e){
    if(e instanceof StagingStorageError)return json({success:false,error:'This storage provider is awaiting activation.'},503);
    if(e instanceof McqError)return json({success:false,error:e.message},e.status);
    // Never return SQL/provider error text, connection strings or undefined counts.
    return json({success:false,error:'External question storage is temporarily unavailable. Please retry.'},503);
  }
}

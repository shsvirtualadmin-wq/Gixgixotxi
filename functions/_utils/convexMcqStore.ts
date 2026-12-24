import {McqError,parseMcq,type QuestionInput} from "./externalMcqStore";
import type {D1McqRow} from "../../src/constants/d1Universities";
import type {Filter,Group,Identity,IndexedRow} from "./unifiedMcqStore";

export interface ConvexMcqEnv{
 MCQ_CONVEX_ENABLED?:string;MCQ_CONVEX_PREFLIGHT?:string;MCQ_CONVEX_SITE_URL?:string;MCQ_CONVEX_READ_TOKEN?:string;MCQ_CONVEX_WRITE_TOKEN?:string;
}
export const convexEnabled=(e:ConvexMcqEnv)=>e.MCQ_CONVEX_ENABLED==="1";
export interface ConvexTransport{request<T>(scope:"read"|"write",op:string,args:Record<string,unknown>):Promise<T>}
const tokenValid=(s?:string)=>typeof s==="string"&&/^[A-Za-z0-9_-]{43,128}$/.test(s);
class ConvexStagingDenied extends McqError{constructor(){super(503,"Convex storage is staging.")}}
const providerId=(id:string)=>/^ext-convex-q-[0-9a-f]{32}$/.test(id);
function endpoint(url:string){
 const u=new URL(url);
 if(u.protocol!=="https:"||!/^[a-z0-9][a-z0-9-]{2,100}(?:\.[a-z]{2}-[a-z]+-[0-9]{1,2})?\.convex\.site$/.test(u.hostname)||u.port||u.username||u.password||u.pathname!=="/"||u.search||u.hash)throw new McqError(503,"Convex endpoint not verified.");
 return u.origin+"/boardly-mcq-v1";
}
export function createConvexTransport(env:ConvexMcqEnv,fetcher:typeof fetch=fetch):ConvexTransport{
 if(!env.MCQ_CONVEX_SITE_URL||!tokenValid(env.MCQ_CONVEX_READ_TOKEN)||!tokenValid(env.MCQ_CONVEX_WRITE_TOKEN)||env.MCQ_CONVEX_READ_TOKEN===env.MCQ_CONVEX_WRITE_TOKEN)throw new McqError(503,"Convex storage is not configured.");
 const url=endpoint(env.MCQ_CONVEX_SITE_URL);
 return {async request<T>(scope:"read"|"write",op:string,args:Record<string,unknown>){
   try{
     const res=await fetcher(url,{method:"POST",redirect:"manual",signal:AbortSignal.timeout(12_000),headers:{"Authorization":"Bearer "+(scope==="read"?env.MCQ_CONVEX_READ_TOKEN:env.MCQ_CONVEX_WRITE_TOKEN),"Content-Type":"application/json","Cache-Control":"no-store"},body:JSON.stringify({op,args})});
     // Never forward server credentials through a redirect; manual works on the pinned Worker date.
     if(res.status>=300&&res.status<400)throw new McqError(503,"Convex endpoint redirected.");
     if(!res.ok){const status=res.status;
       if(status===503){const data=await res.json().catch(()=>null) as {error?:string}|null;if(data?.error==="Convex storage is staging.")throw new ConvexStagingDenied();}
       if(status===400||status===404||status===409||status===403)throw new McqError(status,"Convex rejected the request. Retry the same operation if appropriate.");throw new McqError(503,"Convex question storage temporarily unavailable.");}
     const result=await res.json() as {data?:T};if(!result||!Object.prototype.hasOwnProperty.call(result,"data"))throw new McqError(503,"Convex response unavailable.");
     return result.data as T;
   }catch(e){if(e instanceof McqError)throw e;throw new McqError(503,"Convex question storage temporarily unavailable. Retry the same request.");}
 }};
}
const integer=(v:unknown)=>{if(!Number.isSafeInteger(v)||Number(v)<0)throw new McqError(503,"Invalid Convex count or revision.");return Number(v)};
const rev=(expected:number|undefined,actual:unknown)=>{const r=integer(actual);if(expected!==undefined&&expected!==r)throw new McqError(409,"Convex data changed during paging. Retry the same request.");return r};
function toRow(raw:any):D1McqRow{
 if(!raw||!providerId(raw.id)||!raw.university_id||typeof raw.created_at!=="string")throw new McqError(503,"Convex record unavailable.");
 const q=parseMcq(raw);
 return {id:raw.id,university_id:String(raw.university_id),university_slug:String(raw.university_slug||""),import_batch_id:String(raw.import_batch_id||""),created_at:raw.created_at,...q};
}
async function idFor(u:string,batch:string,index:number){
 const a=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(["boardly-unified-v1",u,batch,index]))));
 return "ext-convex-q-"+Array.from(a.slice(0,16),x=>x.toString(16).padStart(2,"0")).join("");
}
function validateIds(ids:string[],max=2000){if(ids.length>max||ids.some(id=>!providerId(id)))throw new McqError(400,"Invalid Convex question selection.");return [...new Set(ids)]}
type Plan={revision:number;ids:string[]};
type Found={revision:number;rows:unknown[]};
export class ConvexMcqStore{
 constructor(readonly connection:ConvexTransport){}
 async groups():Promise<Group[]>{
   const r=await this.connection.request<{revision:number;groups:Group[]}>("read","groups",{});integer(r.revision);
   if(!Array.isArray(r.groups)||r.groups.length>20000)throw new McqError(503,"Convex summaries unavailable.");
   return r.groups.map(g=>({university_id:String(g.university_id),subject:String(g.subject),topic:String(g.topic),difficulty:String(g.difficulty),question_count:integer(g.question_count),missing_count:integer(g.missing_count),last_at:String(g.last_at)}));
 }
 private async search(f:Filter,consume:(id:string)=>void):Promise<number>{
   if(!f.search||f.search.length>250)throw new McqError(400,"Invalid Convex search.");
   // One HTTP subrequest to protect Workers Free's shared request limit.
   const r=await this.connection.request<{revision:number;ids:string[]}>("read","search",{filter:f});
   const revision=integer(r.revision);
   if(!Array.isArray(r.ids)||r.ids.length>10000||new Set(r.ids).size!==r.ids.length)throw new McqError(503,"Invalid Convex search response.");
   for(const id of r.ids){if(!providerId(id))throw new McqError(503,"Invalid Convex result.");consume(id)}
   return revision;
 }
 async searchCount(f:Filter){let n=0;await this.search(f,()=>{n++});return n}
 private async fetchIds(ids:string[],expected?:number){
   const out:D1McqRow[]=[];let revision=expected;
   for(let i=0;i<ids.length;i+=80){
     const part=ids.slice(i,i+80);
     const result=await this.connection.request<Found>("read","byIds",{ids:part,...(revision===undefined?{}:{revision})});
     revision=rev(revision,result.revision);if(!Array.isArray(result.rows)||result.rows.length>part.length)throw new McqError(503,"Invalid Convex rows.");
     const map=new Map<string,D1McqRow>();for(const raw of result.rows){const q=toRow(raw);if(!part.includes(q.id)||map.has(q.id))throw new McqError(503,"Convex question scope mismatch.");map.set(q.id,q);}
     for(const id of part){const q=map.get(id);if(q)out.push(q);}
   }
   return out;
 }
 async rows(f:Filter,limit:number,offset:number,random=false){
   if(limit<=0)return [];if(!Number.isSafeInteger(limit)||limit>2000||!Number.isSafeInteger(offset)||offset<0)throw new McqError(400,"Invalid pagination.");
   let plan:Plan;
   if(f.search){
     const ids:string[]=[];let n=0;
     const revision=await this.search(f,id=>{if(random){if(n<limit)ids.push(id);else {const j=Math.floor(Math.random()*(n+1));if(j<limit)ids[j]=id;}}else if(n>=offset&&ids.length<limit)ids.push(id);n++});
     plan={ids,revision};
   }else{
     const seed=random?Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join(""):undefined;
     plan=await this.connection.request<Plan>("read","plan",{filter:f,limit,offset:random?0:offset,...(seed?{seed}:{})});
   }
   if(!Array.isArray(plan.ids)||plan.ids.length>limit||new Set(plan.ids).size!==plan.ids.length)throw new McqError(503,"Invalid Convex page.");
   validateIds(plan.ids);const rows=await this.fetchIds(plan.ids,integer(plan.revision));
   if(rows.length!==plan.ids.length)throw new McqError(503,"Convex page changed; retry.");return rows;
 }
 async byIds(ids:string[]){return this.fetchIds(validateIds(ids,500))}
 async importRows(u:Identity,batch:string,raw:IndexedRow[]){
   if(!raw.length)return;if(raw.length>100)throw new McqError(400,"Invalid Convex import chunk.");
   const entries=await Promise.all(raw.map(async({index,input})=>({id:await idFor(u.id,batch,index),index,...parseMcq(input)})));
   const r=await this.connection.request<{added:number}>("write","importRows",{university:{id:u.id,slug:u.slug,name:u.name},batch,entries});
   if(integer(r.added)>entries.length)throw new McqError(503,"Convex import outcome unavailable.");
 }
 async edit(id:string,u:Identity,input:QuestionInput){
   validateIds([id]);const r=await this.connection.request("write","edit",{id,university:{id:u.id,slug:u.slug,name:u.name},input:parseMcq(input)});return toRow(r)
 }
 async moveIds(ids:string[],u:Identity){const values=validateIds(ids,100);if(!values.length)return;const r=await this.connection.request<{changed:number}>("write","moveIds",{ids:values,university:{id:u.id,slug:u.slug,name:u.name}});if(integer(r.changed)!==values.length)throw new McqError(503,"Convex move not confirmed.")}
 async deleteIds(ids:string[]){const values=validateIds(ids,100);if(!values.length)return;const r=await this.connection.request<{changed:number}>("write","deleteIds",{ids:values});if(integer(r.changed)>values.length)throw new McqError(503,"Convex deletion not confirmed.")}
}
export async function convexPreflight(env:ConvexMcqEnv,override?:ConvexTransport):Promise<boolean>{
 if(env.MCQ_CONVEX_PREFLIGHT!=="1")return false;try{
   const conn=override??createConvexTransport(env);
   const p=await conn.request<{provider:string;state:string;revision:number;empty:boolean}>("read","probe",{});
   if(p.provider!=="convex"||p.state!=="staging"||p.revision!==0||p.empty!==true)return false;
   let readDenied=false;try{await conn.request("read","stageWriteProbe",{})}catch(e){readDenied=e instanceof McqError&&e.status===403;}
   let writeDenied=false;try{await conn.request("write","stageWriteProbe",{})}catch(e){writeDenied=e instanceof ConvexStagingDenied;}
   let readStageDenied=false;try{await conn.request("read","groups",{})}catch(e){readStageDenied=e instanceof ConvexStagingDenied;}
   let ownerDenied=false;try{await conn.request("write","activate",{confirm:"activate-empty-boardly-convex"})}catch(e){ownerDenied=e instanceof McqError&&e.status===403;}
   return readDenied&&writeDenied&&readStageDenied&&ownerDenied;
 }catch{return false;}
}

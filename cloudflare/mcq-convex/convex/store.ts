import {v} from "convex/values";
import {internalQuery,internalMutation,fail,matches,searchMatch,groupKey,randomKey,validateIdentity,validateQuestion,validId,idFor,type Q,type M,type Identity,type Question,type Filter} from "./model.js";
import {questionFields,identity,filter,entry} from "./schema.js";
async function gate(ctx:Q|M){
 const g=await ctx.db.query("gate").unique();
 if(!g||g.provider!=="convex")return fail(503,"Convex storage is not configured.");
 return g;
}
async function active(ctx:Q|M){const g=await gate(ctx);if(g.state!=="active")return fail(503,"Convex storage is staging.");return g;}
async function empty(ctx:Q|M){return !(await ctx.db.query("questions").first())&&!(await ctx.db.query("refs").first())&&!(await ctx.db.query("groups").first())&&!(await ctx.db.query("banks").first());}
export const initialize=internalMutation({args:{},handler:async ctx=>{
 const existing=await ctx.db.query("gate").unique();if(existing)return existing.state;
 if(!await empty(ctx))return fail(409,"Convex database was not empty.");
 await ctx.db.insert("gate",{provider:"convex",state:"staging",revision:0});return "staging";
}});
export const activate=internalMutation({args:{confirm:v.literal("activate-empty-boardly-convex")},handler:async ctx=>{
 const g=await gate(ctx);if(g.state!=="staging"||!await empty(ctx)||g.revision!==0)return fail(409,"Expected empty staging storage.");
 await ctx.db.patch(g._id,{state:"active"});return "active";
}});
export const probe=internalQuery({args:{},handler:async ctx=>{const g=await gate(ctx);return {provider:g.provider,state:g.state,revision:g.revision,empty:await empty(ctx)};}});
export const stageWriteProbe=internalMutation({args:{},handler:async ctx=>{await active(ctx);return fail(409,"Probe intentionally never writes.");}});

async function getGroups(ctx:Q,f:Filter){
 const groups=await (f.universityId?ctx.db.query("groups").withIndex("by_uni_key",q=>q.eq("university_id",f.universityId!)):ctx.db.query("groups").withIndex("by_key")).order("asc").take(20001);
 if(groups.length>20000)return fail(503,"Convex summaries exceed limit.");
 return groups.filter(g=>matches(g,f));
}
export const groups=internalQuery({args:{},handler:async ctx=>{
 const g=await active(ctx),rows=await getGroups(ctx,{});
 return {revision:g.revision,groups:rows.map(({university_id,subject,topic,difficulty,question_count,missing_count,last_at})=>({university_id,subject,topic,difficulty,question_count,missing_count,last_at}))};
}});
function sizeCheck(limit:number,offset:number){if(!Number.isSafeInteger(limit)||limit<1||limit>2000||!Number.isSafeInteger(offset)||offset<0)fail(400,"Invalid pagination.");}
function indexedIdList(ids:string[],max:number){if(ids.length>max||new Set(ids).size!==ids.length)fail(400,"Invalid question selection.");ids.forEach(validId);}
const locate=(ctx:Q|M,id:string)=>ctx.db.query("refs").withIndex("by_key_id",q=>q.eq("id",id)).unique();
function body(q:any){const {id,university_id,university_slug,import_batch_id,subject,topic,question,option_a,option_b,option_c,option_d,correct_answer,explanation,difficulty,created_at}=q;return {id,university_id,university_slug,import_batch_id,subject,topic,question,option_a,option_b,option_c,option_d,correct_answer,explanation,difficulty,created_at};}
export const byIds=internalQuery({args:{ids:v.array(v.string()),revision:v.optional(v.number())},handler:async(ctx,{ids,revision})=>{
 indexedIdList(ids,80);const g=await active(ctx);if(revision!==undefined&&revision!==g.revision)return fail(409,"Question storage changed; retry.");
 const result=[];
 for(const id of ids){const ref=await locate(ctx,id);if(ref){const q=await ctx.db.get(ref.question_id);if(!q||q.id!==id)return fail(503,"Question reference unavailable.");result.push(body(q));}}
 return {revision:g.revision,rows:result};
}});
// Group-block ordering is deterministic; a page skips complete groups using their transactional counts.
export const plan=internalQuery({args:{filter,limit:v.number(),offset:v.number(),seed:v.optional(v.string())},handler:async(ctx,{filter:f,limit,offset,seed})=>{
 sizeCheck(limit,offset);if(f.search)return fail(400,"Use search pagination.");
 const status=await active(ctx),gs=await getGroups(ctx,f),out:string[]=[];
 if(seed!==undefined){
   if(!/^[0-9a-f]{32}$/.test(seed))return fail(400,"Invalid sampling seed.");
   // Random weighted draw by group counts without replacement; query only selected indexed range.
   let n=parseInt(seed.slice(0,8),16)>>>0;
   const rng=()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296};
   const remain=gs.map(x=>x.question_count),take=gs.map(()=>0);let total=remain.reduce((a,b)=>a+b,0);
   for(let i=0;i<limit&&total>0;i++,total--){let p=Math.floor(rng()*total);for(let j=0;j<remain.length;j++){if(p<remain[j]){take[j]++;remain[j]--;break;}p-=remain[j];}}
   for(let i=0;i<gs.length;i++)if(take[i]){
     const key=gs[i].key;const pivot=Array.from({length:4},()=>Math.floor(rng()*4294967296).toString(16).padStart(8,"0")).join("");
     const after=await ctx.db.query("refs").withIndex("by_group_random",q=>q.eq("group_key",key).gte("random_key",pivot)).take(take[i]);
     const before=after.length<take[i]?await ctx.db.query("refs").withIndex("by_group_random",q=>q.eq("group_key",key).lt("random_key",pivot)).take(take[i]-after.length):[];
     const ids=[...after,...before].map(r=>r.id);if(ids.length!==take[i])return fail(503,"Convex count reconciliation required.");
     out.push(...ids);
   }
   for(let i=out.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[out[i],out[j]]=[out[j],out[i]];}
 }else for(const g of gs){
   const skip=Math.min(offset,g.question_count);offset-=skip;const n=Math.min(limit-out.length,g.question_count-skip);
   if(n<=0)continue;
   if(skip+n>20000)return fail(503,"Convex deep group page exceeds safe read bound.");
   const refs=await ctx.db.query("refs").withIndex("by_group_time",q=>q.eq("group_key",g.key)).order("desc").take(skip+n);
   if(refs.length!==skip+n)return fail(503,"Convex count reconciliation required.");
   out.push(...refs.slice(skip).map(r=>r.id));if(out.length>=limit)break;
 }
 return {revision:status.revision,ids:out};
}});
// Exact literal substring search on a small batch of payloads, indexed by university when supplied.
// Caller must keep revision constant between pages; no partial count on bound/transport failure.
export const searchPage=internalQuery({args:{filter,cursor:v.union(v.string(),v.null()),revision:v.optional(v.number())},handler:async(ctx,{filter:f,cursor,revision})=>{
 const status=await active(ctx);if(revision!==undefined&&revision!==status.revision)return fail(409,"Question storage changed; retry.");
 if(!f.search||f.search.length>250)return fail(400,"Invalid search.");
 const entries=await (f.universityId?ctx.db.query("refs").withIndex("by_uni_id",q=>q.eq("university_id",f.universityId!)):ctx.db.query("refs").withIndex("by_key_id")).paginate({cursor,numItems:100});
 const ids:string[]=[];
 for(const r of entries.page)if(matches(r,f)){const q=await ctx.db.get(r.question_id);if(!q||q.id!==r.id)return fail(503,"Question reference unavailable.");if(searchMatch(q,f))ids.push(r.id);}
 return {revision:status.revision,ids,cursor:entries.continueCursor,done:entries.isDone};
}});
async function ensureBank(ctx:M,u:Identity){
 validateIdentity(u);const found=await ctx.db.query("banks").withIndex("by_key_id",q=>q.eq("canonical_id",u.id)).unique();
 if(found){if(found.slug!==u.slug)return fail(409,"Canonical university slug changed.");return;}
 await ctx.db.insert("banks",{canonical_id:u.id,slug:u.slug,name:u.name});
}
async function addGroup(ctx:M,key:string,r:{university_id:string;subject:string;topic:string;difficulty:string;created_at:string;missing:boolean}){
 const g=await ctx.db.query("groups").withIndex("by_key",q=>q.eq("key",key)).unique();
 if(!g) await ctx.db.insert("groups",{key,university_id:r.university_id,subject:r.subject,topic:r.topic,difficulty:r.difficulty,question_count:1,missing_count:Number(r.missing),last_at:r.created_at});
 else await ctx.db.patch(g._id,{question_count:g.question_count+1,missing_count:g.missing_count+Number(r.missing),last_at:r.created_at>g.last_at?r.created_at:g.last_at});
}
async function removeGroup(ctx:M,r:{group_key:string;created_at:string;missing:boolean}){
 const g=await ctx.db.query("groups").withIndex("by_key",q=>q.eq("key",r.group_key)).unique();
 if(!g||g.question_count<1||g.missing_count<Number(r.missing))return fail(503,"Convex count reconciliation required.");
 if(g.question_count===1){await ctx.db.delete(g._id);return;}
 const newest=await ctx.db.query("refs").withIndex("by_group_time",q=>q.eq("group_key",r.group_key)).order("desc").first();
 if(!newest)return fail(503,"Convex count reconciliation required.");
 await ctx.db.patch(g._id,{question_count:g.question_count-1,missing_count:g.missing_count-Number(r.missing),last_at:newest.created_at});
}
async function insert(ctx:M,u:Identity,batch:string,id:string,q:Question,at:string){
 const value={id,university_id:u.id,university_slug:u.slug,import_batch_id:batch,created_at:at,...q};
 const question_id=await ctx.db.insert("questions",value);
 const k=groupKey(u.id,q),r={id,question_id,group_key:k,university_id:u.id,subject:q.subject,topic:q.topic,difficulty:q.difficulty,created_at:at,random_key:await randomKey(id),missing:!q.explanation.trim()};
 await ctx.db.insert("refs",r);await addGroup(ctx,k,r);
}
async function existing(ctx:M,id:string){
 const ref=await locate(ctx,id);if(!ref)return null;
 const q=await ctx.db.get(ref.question_id);if(!q||q.id!==ref.id)return fail(503,"Question reference unavailable.");
 return {ref,q};
}
export const importRows=internalMutation({args:{university:identity,batch:v.string(),entries:v.array(entry)},handler:async(ctx,{university:u,batch,entries})=>{
 if(!/^[a-z0-9-]{8,80}$/.test(batch)||!entries.length||entries.length>100)return fail(400,"Invalid import batch.");
 const g=await active(ctx);await ensureBank(ctx,u);
 const seen=new Set<string>();let added=0;const at=new Date().toISOString();
 for(const e of entries){
   const {id,index,...q}=e;validateQuestion(q);validId(id);
   if(!Number.isSafeInteger(index)||index<0||index>10_000_000||seen.has(id)||id!==await idFor(u.id,batch,index))return fail(400,"Invalid deterministic import row.");seen.add(id);
   const prior=await existing(ctx,id);
   if(prior){if(prior.q.university_id!==u.id||prior.q.university_slug!==u.slug||prior.q.import_batch_id!==batch||Object.entries(q).some(([k,v])=>(prior.q as any)[k]!==v))return fail(409,"Existing question conflicts with this import retry.");}
   else {await insert(ctx,u,batch,id,q,at);added++;}
 }
 if(added)await ctx.db.patch(g._id,{revision:g.revision+1});return {added};
}});
async function rewrite(ctx:M,id:string,u:Identity,input?:Question){
 const old=await existing(ctx,id);if(!old)return fail(404,"Question not found.");
 const {q,ref}=old;const changed=input??{subject:q.subject,topic:q.topic,question:q.question,option_a:q.option_a,option_b:q.option_b,option_c:q.option_c,option_d:q.option_d,correct_answer:q.correct_answer,explanation:q.explanation,difficulty:q.difficulty};
 validateQuestion(changed);
 await ctx.db.patch(q._id,{...changed,university_id:u.id,university_slug:u.slug});
 // Remove old membership first; ensure last_at is based on still-existing refs.
 await ctx.db.delete(ref._id);await removeGroup(ctx,ref);
 const key=groupKey(u.id,changed);const newRef={id,question_id:q._id,group_key:key,university_id:u.id,subject:changed.subject,topic:changed.topic,difficulty:changed.difficulty,created_at:q.created_at,random_key:ref.random_key,missing:!changed.explanation.trim()};
 await ctx.db.insert("refs",newRef);await addGroup(ctx,key,newRef);
 return body({...q,...changed,university_id:u.id,university_slug:u.slug});
}
export const edit=internalMutation({args:{id:v.string(),university:identity,input:v.object(questionFields)},handler:async(ctx,{id,university:u,input})=>{
 validId(id);const g=await active(ctx);await ensureBank(ctx,u);const result=await rewrite(ctx,id,u,input);await ctx.db.patch(g._id,{revision:g.revision+1});return result;
}});
export const moveIds=internalMutation({args:{ids:v.array(v.string()),university:identity},handler:async(ctx,{ids,university:u})=>{
 indexedIdList(ids,100);const g=await active(ctx);if(!ids.length)return {changed:0};await ensureBank(ctx,u);
 for(const id of ids)await rewrite(ctx,id,u);await ctx.db.patch(g._id,{revision:g.revision+1});return {changed:ids.length};
}});
export const deleteIds=internalMutation({args:{ids:v.array(v.string())},handler:async(ctx,{ids})=>{
 indexedIdList(ids,100);const g=await active(ctx);let changed=0;
 for(const id of ids){const found=await existing(ctx,id);if(found){await ctx.db.delete(found.ref._id);await ctx.db.delete(found.q._id);await removeGroup(ctx,found.ref);changed++;}}
 if(changed)await ctx.db.patch(g._id,{revision:g.revision+1});return {changed};
}});

import type {DataModelFromSchemaDefinition,GenericQueryCtx,GenericMutationCtx,QueryBuilder,MutationBuilder} from "convex/server";
import {internalQueryGeneric,internalMutationGeneric} from "convex/server";
import type {Infer} from "convex/values";
import schema,{filter,identity,questionFields} from "./schema.js";
import {v,ConvexError} from "convex/values";
export type DataModel=DataModelFromSchemaDefinition<typeof schema>;
export type Q=GenericQueryCtx<DataModel>;
export type M=GenericMutationCtx<DataModel>;
export const internalQuery:QueryBuilder<DataModel,"internal">=internalQueryGeneric;
export const internalMutation:MutationBuilder<DataModel,"internal">=internalMutationGeneric;
export type Filter=Infer<typeof filter>;
export type Identity=Infer<typeof identity>;
const questionInput=v.object(questionFields);
export type Question=Infer<typeof questionInput>;
export const fail=(code:number,message:string):never=>{throw new ConvexError({code,message})};
export function strictStr(v:string,max:number,allowEmpty=false){
 if(typeof v!=="string"||v.length>max||(!allowEmpty&&!v.trim())||v!==v.trim()) fail(400,"Invalid question or bank field.");
}
export function validateQuestion(q:Question){
 strictStr(q.subject,120);strictStr(q.topic,160);strictStr(q.question,8000);
 for(const x of [q.option_a,q.option_b,q.option_c,q.option_d])strictStr(x,2000);
 if(new Set([q.option_a,q.option_b,q.option_c,q.option_d]).size!==4||!["A","B","C","D"].includes(q.correct_answer)||!["easy","medium","hard"].includes(q.difficulty))fail(400,"Invalid answer or difficulty.");
 strictStr(q.explanation,8000,true);
}
export function validateIdentity(u:Identity){strictStr(u.id,180);strictStr(u.slug,80);strictStr(u.name,120);if(!/^[a-z0-9][a-z0-9-]*$/.test(u.slug))fail(400,"Invalid canonical university.");}
export const validId=(id:string)=>{if(!/^ext-convex-q-[0-9a-f]{32}$/.test(id))fail(400,"Invalid Convex question ID.");};
export const groupKey=(u:string,q:Pick<Question,"subject"|"topic"|"difficulty">)=>JSON.stringify([u,q.subject,q.topic,q.difficulty]);
export function matches(x:{university_id:string;subject:string;topic:string;difficulty:string},f:Filter){
 return (!f.universityId||x.university_id===f.universityId)&&(!f.subject||(f.exact?x.subject===f.subject:x.subject.toLowerCase()===f.subject.toLowerCase()))&&(!f.topic||(f.exact?x.topic===f.topic:x.topic.toLowerCase()===f.topic.toLowerCase()))&&(!f.difficulty||x.difficulty.toLowerCase()===f.difficulty.toLowerCase());
}
export const searchMatch=(x:Question,f:Filter)=>!f.search||[x.question,x.option_a,x.option_b,x.option_c,x.option_d,x.topic].some(s=>s.toLowerCase().includes(f.search!.toLowerCase()));
export async function idFor(uni:string,batch:string,index:number){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(["boardly-unified-v1",uni,batch,index])));
 return "ext-convex-q-"+Array.from(new Uint8Array(digest).slice(0,16),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function randomKey(id:string){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("boardly-random:"+id));
 return Array.from(new Uint8Array(digest).slice(0,16),b=>b.toString(16).padStart(2,"0")).join("");
}

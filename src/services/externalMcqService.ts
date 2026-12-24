import {auth} from '../lib/firebase';
import type {Bank, BankPage, Topic, Question, QuestionInput, Provider} from '../../functions/_utils/externalMcqStore';

export type {Bank,BankPage,Topic,Question,QuestionInput,Provider};
export type Directory={enabled:boolean;complete:boolean;total:number|null;providers:Array<{provider:Provider;status:'available'|'unavailable';banks:Bank[]|null;total:number|null}>};
const base='/api/external-mcqs';
async function call<T>(path:string,init:RequestInit={},admin=false):Promise<T>{
 const headers=new Headers(init.headers);if(init.body)headers.set('Content-Type','application/json');
 if(admin){
   const token=await auth.currentUser?.getIdToken(false);
   if(!token)throw Error('Sign in to your admin account.');
   headers.set('Authorization','Bearer '+token);
 }
 const r=await fetch(base+path,{...init,headers,credentials:'same-origin',cache:'no-store'});
 const data=await r.json().catch(()=>null);
 if(!r.ok||!data?.success)throw Error(data?.error||'Additional MCQ storage is unavailable.');
 return data as T;
}
const path=(bank:string,admin=false)=> (admin?'/admin':'')+'/banks/'+encodeURIComponent(bank);
const post=(b:unknown)=>({method:'POST',body:JSON.stringify(b)});
export const externalMcqs={
 directory:(signal?:AbortSignal)=>call<Directory>('/directory',{signal}),
 probe:(provider:Provider)=>call<{connected:boolean;restricted:boolean;gateWriteDenied:boolean;rls:boolean;state:string;provider:Provider|null;stagingWriteDenied:boolean}>('/admin/probe?provider='+provider,{},true),
 topics:(id:string,signal?:AbortSignal)=>call<{bank:Bank;topics:Topic[]}>(path(id)+'/topics',{signal}),
 page:(id:string,p:{subject?:string;topic?:string;offset?:number;limit?:number;random?:boolean},signal?:AbortSignal)=>{
   const q=new URLSearchParams();for(const [k,v] of Object.entries(p))if(v!==undefined)q.set(k,k==='random'?(v?'1':'0'):String(v));
   return call<BankPage>(path(id)+'/questions?'+q,{signal});
 },
 grade:(id:string,question:string,selected:number)=>call<{results:Array<{id:string;selected:number;correctIndex:number;isCorrect:boolean;explanation:string}>}>(path(id)+'/grade',post({answers:[{id:question,selected}]})),
 report:(id:string,question:string,comment:string)=>call<{reportId:string}>(path(id)+'/report',post({id:question,reason:'question_issue',comment})),
 create:(provider:Provider,slug:string,name:string,university_slug:string)=>call<{bank:Bank}>('/admin/banks',post({provider,slug,name,university_slug}),true),
 importChunk:(bank:string,batch:string,offset:number,questions:QuestionInput[])=>call<{inserted:number;alreadyPresent:number;bank:Bank}>(path(bank,true)+'/import',post({batch,offset,questions}),true),
 readQuestion:(bank:string,id:string)=>call<{question:Question}>(path(bank,true)+'/questions/'+encodeURIComponent(id),{},true),
 editQuestion:(bank:string,id:string,question:unknown)=>call<{question:Question}>(path(bank,true)+'/questions/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(question)},true),
 reports:(bank:string)=>call<{reports:Array<{id:string;mcq_id:string;reason:string;comment:string;status:string;created_at:string}>}>(path(bank,true)+'/reports',{},true),
 resolveReport:(bank:string,id:string,status:string)=>call<{success:boolean}>(path(bank,true)+'/reports/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify({status})},true),
};
export async function externalBatchId(bank:string,questions:QuestionInput[]):Promise<string>{
 const v=new TextEncoder().encode(JSON.stringify([bank,questions]));
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',v));
 return 'import-'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}

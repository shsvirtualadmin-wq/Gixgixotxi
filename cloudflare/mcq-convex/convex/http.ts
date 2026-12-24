import {httpRouter,httpActionGeneric,makeFunctionReference} from "convex/server";
import {ConvexError} from "convex/values";
const router=httpRouter();
const readOps=new Set(["probe","groups","byIds","plan"]);
const writeOps=new Set(["stageWriteProbe","importRows","edit","moveIds","deleteIds"]);
const equal=(a:string,b:string)=>{let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return d===0};
const res=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
router.route({path:"/boardly-mcq-v1",method:"POST",handler:httpActionGeneric(async(ctx,req)=>{
 const read=process.env.BOARDLY_MCQ_READ_TOKEN??"",write=process.env.BOARDLY_MCQ_WRITE_TOKEN??"";
 if(!/^[A-Za-z0-9_-]{43,128}$/.test(read)||!/^[A-Za-z0-9_-]{43,128}$/.test(write)||equal(read,write))return res(503,{error:"Provider credentials not configured."});
 const token=req.headers.get("Authorization")??"";
 const canWrite=equal(token,"Bearer "+write),canRead=equal(token,"Bearer "+read);
 if(!canWrite&&!canRead)return res(401,{error:"Unauthorized."});
 try{
   // A hard request bound is enforced even when Content-Length is missing.
   const reader=req.body?.getReader();if(!reader)return res(400,{error:"Invalid body."});
   const chunks:Uint8Array[]=[];let length=0;while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>4_000_000){await reader.cancel();return res(413,{error:"Request too large."});}chunks.push(value);}
   const bytes=new Uint8Array(length);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.length;}
   const body=JSON.parse(new TextDecoder().decode(bytes));const op=body?.op,args=body?.args;
   if(typeof op!=="string"||!args||typeof args!=="object"||Array.isArray(args))return res(400,{error:"Invalid request."});
   // Both scopes are purpose-separated: write token cannot retrieve full questions/keys.
   if(op==="search"&&canRead){
     // Keep a complete indexed search inside ONE Worker subrequest; internal Convex
     // queries cross-check revision and return bounded ID sets, never payloads.
     let cursor:string|null=null,revision:number|undefined;const ids:string[]=[];
     for(let i=0;i<100;i++){
       const page=await ctx.runQuery(makeFunctionReference<"query">("store:searchPage"),{filter:args.filter,cursor,...(revision===undefined?{}:{revision})}) as {revision:number;ids:string[];cursor:string;done:boolean};
       if(revision!==undefined&&revision!==page.revision)return res(409,{error:"Question storage changed; retry."});
       revision=page.revision;ids.push(...page.ids);
       if(ids.length>10000)return res(503,{error:"Search exceeded safe bound."});
       if(page.done)return res(200,{data:{revision,ids}});
       if(cursor===page.cursor)return res(503,{error:"Search cursor did not advance."});cursor=page.cursor;
     }
     return res(503,{error:"Search exceeded safe read bound."});
   }
   if(readOps.has(op)&&canRead){const data=await ctx.runQuery(makeFunctionReference<"query">("store:"+op),args);return res(200,{data});}
   if(writeOps.has(op)&&canWrite){const data=await ctx.runMutation(makeFunctionReference<"mutation">("store:"+op),args);return res(200,{data});}
   return res(403,{error:"Operation forbidden."});
 }catch(e){
   if(e instanceof ConvexError&&typeof e.data==="object"&&e.data!==null&&"code" in e.data&&"message" in e.data){
     const code=Number(e.data.code);if([400,404,409,503].includes(code))return res(code,{error:String(e.data.message).slice(0,160)});
   }
   // No logging of request bodies, credentials, question content, or provider exception details.
   return res(503,{error:"Convex question storage unavailable."});
 }
})});
export default router;

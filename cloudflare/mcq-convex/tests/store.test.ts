import {describe,it,expect,vi} from "vitest";
import {convexTest} from "convex-test";
import {makeFunctionReference} from "convex/server";
import schema from "../convex/schema";
import {ConvexMcqStore,createConvexTransport,convexPreflight} from "../../../functions/_utils/convexMcqStore";
import {idFor} from "../convex/model";

const modules={
 "../convex/_generated/api.js":async()=>({}), // test root marker, generated production API is unnecessary
 "../convex/store.ts":()=>import("../convex/store"),
 "../convex/http.ts":()=>import("../convex/http"),
};
const read="r".repeat(64),write="w".repeat(64);
const env={MCQ_CONVEX_SITE_URL:"https://boardly-mcq-test.convex.site",MCQ_CONVEX_READ_TOKEN:read,MCQ_CONVEX_WRITE_TOKEN:write,MCQ_CONVEX_PREFLIGHT:"1"};
const U={id:"nust-canonical",slug:"nust",name:"NUST"},V={id:"fast-canonical",slug:"fast",name:"FAST"};
const q=(text:string,subject="Mathematics",topic="Algebra",explanation="Explanation",difficulty:"easy"|"medium"|"hard"="medium")=>({
 question:text,subject,topic,option_a:"First",option_b:"Second",option_c:"Third",option_d:"Fourth",correct_answer:"B" as const,explanation,difficulty,
});
const row=(index:number,input:ReturnType<typeof q>)=>({index,input});
const B="test-batch-01";
const refMutation=(name:string)=>makeFunctionReference<"mutation">("store:"+name);
const setup=async()=>{
 vi.stubEnv("BOARDLY_MCQ_READ_TOKEN",read);vi.stubEnv("BOARDLY_MCQ_WRITE_TOKEN",write);
 const t=convexTest(schema,modules);
 await t.mutation(refMutation("initialize"),{});
 const http=(token:string,op:string,args:unknown={})=>t.fetch("/boardly-mcq-v1",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({op,args})});
 const fetcher:typeof fetch=async(url,init)=>{const parsed=new URL(String(url));expect(parsed.origin).toBe("https://boardly-mcq-test.convex.site");expect(init?.redirect).toBe("manual");return t.fetch(parsed.pathname,init)};
 const connection=createConvexTransport(env,fetcher);const store=new ConvexMcqStore(connection);
 return {t,http,store,connection};
};
describe("Convex isolated HTTP/runtime",()=>{
 it("denies anonymous and scope crossing, gates staging, owner-only activation and real empty probe",async()=>{
  const {t,http,store,connection}=await setup();
  expect((await http("not-authorized","probe")).status).toBe(401);
  expect((await http(read,"importRows")).status).toBe(403);
  expect((await http(write,"groups")).status).toBe(403);
  expect((await http(write,"activate",{confirm:"activate-empty-boardly-convex"})).status).toBe(403);
  expect((await http(write,"stageWriteProbe")).status).toBe(503);
  expect(await convexPreflight(env,connection)).toBe(true);
  await expect(store.groups()).rejects.toThrow();
  await t.mutation(refMutation("activate"),{confirm:"activate-empty-boardly-convex"});
  expect(await store.groups()).toEqual([]);
  expect(await convexPreflight(env,connection)).toBe(false);
  expect((await http(read,"probe")).headers.get("cache-control")).toBe("no-store");
 });
 it("atomic deterministic import retry, rollback on changed payload, grouping, filtering and indexed unique pages",async()=>{
  const {t,store}=await setup();await t.mutation(refMutation("activate"),{confirm:"activate-empty-boardly-convex"});
  const rows=[row(0,q("Linear slope 1")),row(1,q("Linear slope 2","Mathematics","Algebra","")),row(2,q("Circular velocity","Physics","Motion","Formula","hard"))];
  await store.importRows(U,B,rows);await store.importRows(U,B,rows);
  expect((await store.groups()).reduce((a,b)=>a+b.question_count,0)).toBe(3);
  expect((await store.groups()).reduce((a,b)=>a+b.missing_count,0)).toBe(1);
  await expect(store.importRows(U,B,[row(99,q("must roll back")),row(0,q("conflict"))])).rejects.toThrow();
  expect((await store.groups()).reduce((a,b)=>a+b.question_count,0)).toBe(3);
  expect(await store.byIds([await idFor(U.id,B,99)])).toEqual([]);
  const lower=await store.rows({universityId:U.id,subject:"mathematics",topic:"algebra"},10,0);
  expect(lower.length).toBe(2);expect(lower.every(x=>x.correct_answer==="B")).toBe(true);
  expect(await store.rows({universityId:U.id,subject:"mathematics",exact:true},10,0)).toEqual([]);
  const a=await store.rows({universityId:U.id},1,0),b=await store.rows({universityId:U.id},2,1);
  expect(new Set([...a,...b].map(x=>x.id)).size).toBe(3);
  expect((await store.rows({universityId:U.id},3,0,true)).length).toBe(3);
  expect(await store.searchCount({universityId:U.id,search:"LINEAR slope"})).toBe(2);
  expect((await store.rows({search:"Linear"},1,1)).length).toBe(1);
  const id0=await idFor(U.id,B,0),id1=await idFor(U.id,B,1);
  expect((await store.byIds([id1,id0])).map(x=>x.id)).toEqual([id1,id0]);
  const edited=await store.edit(id1,V,q("Updated","Physics","Motion","Now explained"));
  expect(edited.university_id).toBe(V.id);expect(edited.id).toBe(id1);
  expect((await store.groups()).reduce((a,b)=>a+b.missing_count,0)).toBe(0);
  await store.moveIds([id0],V);expect((await store.byIds([id0]))[0].university_id).toBe(V.id);
  await store.deleteIds([id1]);await store.deleteIds([id1]);expect(await store.byIds([id1])).toEqual([]);
  expect((await store.groups()).reduce((a,b)=>a+b.question_count,0)).toBe(2);
  const refs=await t.run(async ctx=>ctx.db.query("refs").collect());expect(refs.length).toBe(2);
 });
 it("rejects bad endpoint and shared secrets, never forwards redirected auth",async()=>{
  expect(()=>createConvexTransport({...env,MCQ_CONVEX_SITE_URL:"https://example.com"})).toThrow();
  expect(()=>createConvexTransport({...env,MCQ_CONVEX_WRITE_TOKEN:read})).toThrow();
  expect(()=>createConvexTransport({...env,MCQ_CONVEX_SITE_URL:"https://determined-gecko-765.eu-west-1.convex.site.evil.test"})).toThrow();
  let calls=0;
  const redirected=createConvexTransport({...env,MCQ_CONVEX_SITE_URL:"https://determined-gecko-765.eu-west-1.convex.site"},async(input,init)=>{
   calls++;expect(String(input)).toBe("https://determined-gecko-765.eu-west-1.convex.site/boardly-mcq-v1");expect(init?.redirect).toBe("manual");
   return new Response(null,{status:302,headers:{Location:"https://other.test/"}});
  });
  await expect(redirected.request("read","probe",{})).rejects.toThrow("redirected");
  expect(calls).toBe(1);

 });
});

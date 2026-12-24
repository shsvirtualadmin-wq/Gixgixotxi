import assert from 'node:assert/strict';
export function createConvexFixture(){
 const records=new Map();let revision=0,active=false;
 const read='r'.repeat(64),write='w'.repeat(64);
 const env={MCQ_CONVEX_SITE_URL:'https://boardly-mcq-fixture.convex.site',MCQ_CONVEX_READ_TOKEN:read,MCQ_CONVEX_WRITE_TOKEN:write,MCQ_CONVEX_PREFLIGHT:'1'};
 const ok=data=>Response.json({data}),fail=(status,error)=>Response.json({error},{status});
 const reads=['probe','groups','plan','byIds','search'],writes=['stageWriteProbe','importRows','edit','moveIds','deleteIds'];
 const match=(r,f)=>!f||(!f.universityId||r.university_id===f.universityId)&&(!f.subject||(f.exact?r.subject===f.subject:r.subject.toLowerCase()===f.subject.toLowerCase()))&&(!f.topic||(f.exact?r.topic===f.topic:r.topic.toLowerCase()===f.topic.toLowerCase()))&&(!f.difficulty||r.difficulty.toLowerCase()===f.difficulty.toLowerCase())&&(!f.search||[r.question,r.topic,r.option_a,r.option_b,r.option_c,r.option_d].some(s=>s.toLowerCase().includes(f.search.toLowerCase())));
 const fetcher=async(input,init)=>{
  const u=new URL(String(input));assert.equal(u.origin,env.MCQ_CONVEX_SITE_URL);assert.equal(u.pathname,'/boardly-mcq-v1');assert.equal(init.redirect,'manual');
  const {op,args}=JSON.parse(init.body),token=new Headers(init.headers).get('Authorization');
  if(![read,write].map(x=>'Bearer '+x).includes(token))return fail(401,'Unauthorized.');
  if(!(token==='Bearer '+read&&reads.includes(op)||token==='Bearer '+write&&writes.includes(op)))return fail(403,'Operation forbidden.');
  if(op==='probe')return ok({provider:'convex',state:active?'active':'staging',revision,empty:!records.size});
  if(!active)return fail(503,'Convex storage is staging.');
  const filtered=[...records.values()].filter(r=>match(r,args.filter));
  if(op==='groups'){
   const groups=new Map();for(const r of records.values()){const k=JSON.stringify([r.university_id,r.subject,r.topic,r.difficulty]);const g=groups.get(k)||{university_id:r.university_id,subject:r.subject,topic:r.topic,difficulty:r.difficulty,question_count:0,missing_count:0,last_at:r.created_at};g.question_count++;g.missing_count+=Number(!r.explanation);groups.set(k,g);}
   return ok({revision,groups:[...groups.values()]});
  }
  if(op==='plan')return ok({revision,ids:filtered.slice(args.seed?0:args.offset,(args.seed?0:args.offset)+args.limit).map(r=>r.id)});
  if(op==='search')return ok({revision,ids:filtered.map(r=>r.id)});
  if(op==='byIds')return args.revision!==undefined&&args.revision!==revision?fail(409,'Changed'):ok({revision,rows:args.ids.flatMap(id=>records.has(id)?[records.get(id)]:[])});
  if(op==='importRows'){
   const staged=new Map(records);let added=0;
   for(const e of args.entries){const {index,...q}=e;const old=staged.get(q.id);
    const row={...q,university_id:args.university.id,university_slug:args.university.slug,import_batch_id:args.batch,created_at:'2026-12-24T00:00:00.000Z'};
    if(old&&JSON.stringify(old)!==JSON.stringify(row))return fail(409,'Conflict');
    if(!old){staged.set(row.id,row);added++;}
   }
   records.clear();for(const x of staged)records.set(...x);if(added)revision++;return ok({added});
  }
  if(op==='edit'){const old=records.get(args.id);if(!old)return fail(404,'Missing');const row={...old,...args.input,university_id:args.university.id,university_slug:args.university.slug};records.set(row.id,row);revision++;return ok(row)}
  if(op==='moveIds'){if(args.ids.some(id=>!records.has(id)))return fail(404,'Missing');for(const id of args.ids){records.set(id,{...records.get(id),university_id:args.university.id,university_slug:args.university.slug})}revision++;return ok({changed:args.ids.length})}
  if(op==='deleteIds'){let changed=0;for(const id of args.ids)if(records.delete(id))changed++;if(changed)revision++;return ok({changed})}
  return fail(409,'Probe intentionally never writes.');
 };
 return {env,fetcher,records,activate(){active=true}};
}

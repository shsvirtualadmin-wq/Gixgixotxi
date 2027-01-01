import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { hasTopicMastery, masteryDateKey, MASTERY_RESERVE_SQL } from '../src/utils/topicMastery.ts';

test('entitlement matches display tier, not legacy ID or hierarchy',()=>{
  // The plan spec intentionally displays legacy "plus" as Pro and "pro" as Plus.
  assert.equal(hasTopicMastery('free'),false);
  assert.equal(hasTopicMastery('pro'),false);
  assert.equal(hasTopicMastery('plus'),true);
  assert.equal(hasTopicMastery('max'),true);
  assert.equal(hasTopicMastery(undefined),false);
  assert.equal(masteryDateKey(Date.parse('2026-12-25T19:00:00Z')),'2026-12-26');
});
test('shared daily limits are atomic, separate by user/day and do not overwrite prior usage',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE daily_starter_usage(uid TEXT,pkt_date TEXT,tests_started INT,practice_attempts INT,questions_solved INT,ai_tutor_tokens INT,updated_at INT,PRIMARY KEY(uid,pkt_date))');
  const reserve=db.prepare(MASTERY_RESERVE_SQL);
  db.exec("INSERT INTO daily_starter_usage VALUES('u','2026-12-25',59,64,86,12,0)");
  assert.equal(reserve.run('u','2026-12-25',60,1).changes,1);
  assert.equal(reserve.run('u','2026-12-25',60,2).changes,0);
  assert.deepEqual({...db.prepare("SELECT tests_started,practice_attempts,questions_solved,ai_tutor_tokens FROM daily_starter_usage WHERE uid='u'").get()},{tests_started:60,practice_attempts:64,questions_solved:86,ai_tutor_tokens:12});
  assert.equal(reserve.run('u','2026-12-26',60,3).changes,1);
  for(let i=0;i<120;i++)assert.equal(reserve.run('m','2026-12-25',120,4).changes,1);
  assert.equal(reserve.run('m','2026-12-25',120,4).changes,0);
  db.close();
});

const {outputFiles}=await build({entryPoints:['cloudflare/worker.ts'],bundle:true,write:false,format:'esm',platform:'node',define:{'import.meta.env.DEV':'false'},plugins:[{
  name:'fixture-auth-only',setup(plugin){
    plugin.onResolve({filter:/^(pg|@libsql\/client\/web|@tidbcloud\/serverless)$/},({path})=>({path,namespace:'unused-provider'}));
    plugin.onLoad({filter:/.*/,namespace:'unused-provider'},({path})=>({contents:path==='pg'?'export class Client{}':path.startsWith('@libsql')?'export function createClient(){throw new Error("unused");}':'export class DatabaseError extends Error{}; export function connect(){throw new Error("unused");}'}));

    plugin.onLoad({filter:/cloudflare\/worker\.ts$/},({path})=>{
      let contents=readFileSync(path,'utf8');
      let begin=contents.indexOf('export async function verifyFirebaseIdToken(');
      let at=contents.indexOf('const authHeader = req.headers.get',begin);
      assert.ok(at>begin);
      contents=contents.slice(0,at)+`const fixture=req.headers.get('Authorization'); if(fixture?.startsWith('Bearer fixture-')) { const uid=fixture.slice(15); return {uid,role:'student',emailVerified:true} as any; } if(!fixture) return null; `+contents.slice(at);
      begin=contents.indexOf('export async function resolveWorkerUserPlanTier(');
      at=contents.indexOf("if (user.role === 'superadmin')",begin);
      contents=contents.slice(0,at)+`if(user.uid==='max-linked'||user.uid==='max-native') return 'max' as PlanTier; if(['free','pro','plus','max'].includes(user.uid)) return user.uid as PlanTier; `+contents.slice(at);
      contents=contents.replace('const unified = unifiedEnabled(env) ? new UnifiedPg(env) : null;', 'const unified = (env as any).FIXTURE_UNIFIED || (unifiedEnabled(env) ? new UnifiedPg(env) : null);');
      return {contents,loader:'ts'};
    });
  }
}]});
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));

test('real worker routes gate topics, chapter pages and quota-charged practice; ordinary practice remains available',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE universities(id TEXT PRIMARY KEY,slug TEXT,name TEXT,logo_url TEXT,sort_order INTEGER,mcq_count INTEGER,is_live INTEGER,created_at TEXT);
    CREATE TABLE mcqs(id TEXT PRIMARY KEY,university_id TEXT,subject TEXT,topic TEXT,question TEXT,option_a TEXT,option_b TEXT,option_c TEXT,option_d TEXT,correct_answer TEXT,explanation TEXT,difficulty TEXT,created_at TEXT);
    CREATE TABLE daily_starter_usage(uid TEXT,pkt_date TEXT,tests_started INT,practice_attempts INT,questions_solved INT,ai_tutor_tokens INT,updated_at INT,PRIMARY KEY(uid,pkt_date));
    INSERT INTO universities VALUES('uni_nust_net','nust-net','NUST','',0,30,1,'');`);
  const insert=db.prepare("INSERT INTO mcqs VALUES(?,?,?,?,?,'one','two','three','four','B','working','hard','2026-12-25')");
  for(let i=0;i<30;i++)insert.run('q'+i,'uni_nust_net','Math','Algebra','Q'+i);
  insert.run('extra','uni_nust_net','Math','General','Other topic');
  const prepare=(sql,args=[])=>({bind:(...a)=>prepare(sql,a),first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({success:true,results:db.prepare(sql).all(...args)}),run:async()=>({success:true,meta:{changes:Number(db.prepare(sql).run(...args).changes)}})});
  const env={DB:{prepare,batch:async ss=>Promise.all(ss.map(s=>s.run()))}};
  let calls=0;
  const call=async(path,tier,method='GET')=>{
    const r=await worker.fetch(new Request('https://boardly.cfd'+path,{method,headers:{'CF-Connecting-IP':'203.0.113.'+(++calls),...(tier?{Authorization:'Bearer fixture-'+tier}:{})}}),env,{waitUntil(){}});
    return {status:r.status,data:await r.json(),cache:r.headers.get('cache-control')};
  };
  const query='university_id=uni_nust_net&subject=Math&topic=Algebra&chapter_browse=1&limit=200';
  for(const tier of [undefined,'free','pro']){
    const code=tier?403:401;
    assert.equal((await call('/api/mcqs?'+query,tier)).status,code);
    assert.equal((await call('/api/mcqs/topics?university_id=uni_nust_net&mastery=1',tier)).status,code);
    assert.equal((await call('/api/mcqs/mastery-practice?'+query,tier,'POST')).status,code);
  }
  for(const tier of ['plus','max']){
    const inventory=await call('/api/mcqs/topics?university_id=uni_nust_net&mastery=1',tier);
    assert.equal(inventory.status,200,JSON.stringify(inventory.data));assert.equal(inventory.data.totalMcqs,31);
    const first=await call('/api/mcqs?'+query,tier);assert.equal(first.status,200,JSON.stringify(first.data));assert.equal(first.cache,'private, no-store');
    assert.equal(first.data.mcqs.length,24);assert.equal(first.data.total,30);assert.equal(first.data.mcqs[0].correct_answer,'B');
    const second=await call('/api/mcqs?'+query+'&offset=24',tier);assert.equal(second.data.mcqs.length,6);
    assert.equal(new Set([...first.data.mcqs,...second.data.mcqs].map(q=>q.id)).size,30);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM daily_starter_usage').get().n,tier==='plus'?0:1);
    const practice=await call('/api/mcqs/mastery-practice?'+query,tier,'POST');assert.equal(practice.status,200,JSON.stringify(practice.data));assert.equal(practice.data.mcqs.length,24);
    assert.equal(db.prepare('SELECT tests_started FROM daily_starter_usage WHERE uid=?').get(tier).tests_started,1);
    db.prepare('UPDATE daily_starter_usage SET tests_started=? WHERE uid=?').run(tier==='plus'?60:120,tier);
    assert.equal((await call('/api/mcqs/mastery-practice?'+query,tier,'POST')).status,429);
  }
  const regular=await call('/api/mcqs?university_id=uni_nust_net&subject=Math&topic=General&sampling=fresh&practice_exact=1&limit=24');
  assert.equal(regular.status,200);assert.equal(regular.data.mcqs.length,1);assert.equal(regular.data.mcqs[0].id,'extra');
  // Regular exact-topic practice must not inherit Topic Mastery's 24-card page cap.
  for(let i=0;i<129;i++)insert.run('general-'+i,'uni_nust_net','Math','General','General question '+i);
  const fullRegular=await call('/api/mcqs?university_id=uni_nust_net&subject=Math&topic=General&sampling=fresh&practice_exact=1&limit=100');
  assert.equal(fullRegular.status,200,JSON.stringify(fullRegular.data));
  assert.equal(fullRegular.data.total,130);
  assert.equal(fullRegular.data.mcqs.length,100);
  assert.equal(new Set(fullRegular.data.mcqs.map(q=>q.id)).size,100);
  assert.ok(fullRegular.data.mcqs.every(q=>q.university_id==='uni_nust_net'&&q.subject==='Math'&&q.topic==='General'&&!q.correct_answer&&!q.explanation));
  assert.equal((await call('/api/mcqs?university_id=uni_nust_net&subject=Math&topic=General&chapter_browse=1&limit=100','plus')).data.mcqs.length,24);
  db.close();
});

test('combined mastery inventory, pages and practice include only eligible native and linked rows across seven stores',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE universities(id TEXT PRIMARY KEY,slug TEXT,name TEXT,logo_url TEXT,sort_order INTEGER,mcq_count INTEGER,is_live INTEGER,created_at TEXT);
    CREATE TABLE mcqs(id TEXT PRIMARY KEY,university_id TEXT,subject TEXT,topic TEXT,question TEXT,option_a TEXT,option_b TEXT,option_c TEXT,option_d TEXT,correct_answer TEXT,explanation TEXT,difficulty TEXT,created_at TEXT);
    CREATE TABLE daily_starter_usage(uid TEXT,pkt_date TEXT,tests_started INT,practice_attempts INT,questions_solved INT,ai_tutor_tokens INT,updated_at INT,PRIMARY KEY(uid,pkt_date));
    INSERT INTO universities VALUES('uni_nust_net','nust-net','NUST','',0,12,1,''),('uni_uet_ecat','uet-ecat','UET','',1,10,1,''),('uni_fast_nuces','fast-nuces','FAST','',2,10,1,''),('uni_sat','sat','SAT','',3,10,1,'');`);
  const insert=db.prepare("INSERT INTO mcqs VALUES(?,?,?,?,?,'one','two','three','four','B','working','hard','2026-12-25')");
  const d1 = [
    ['uni_nust_net','Mathematics','Algebra',12], ['uni_uet_ecat','Mathematics','Algebra',10],
    ['uni_fast_nuces','Mathematics','Algebra',10], ['uni_uet_ecat','Biology','Algebra',9],
    ['uni_sat','Mathematics','Algebra',10], ['uni_uet_ecat','Mathematics','Geometry',3]
  ];
  for(const [bank,subject,topic,count] of d1)for(let i=0;i<count;i++)insert.run(bank+subject+topic+i,bank,subject,topic,bank+subject+topic+i);
  const providers=['neon','supabase','turso','aiven','convex','appwrite'];
  const extRows=providers.flatMap(provider=>['uni_nust_net','uni_uet_ecat','uni_fast_nuces'].flatMap(bank=>Array.from({length:2},(_,i)=>({
    provider,id:'ext-'+provider+'-'+bank+'-'+i,university_id:bank,subject:'Mathematics',topic:'Algebra',question:provider+bank+i,
    option_a:'a',option_b:'b',option_c:'c',option_d:'d',correct_answer:'B',explanation:'work',difficulty:'hard',created_at:'2026-12-25'
  }))));
  let full=true, corrupt=false, metadataReads=0;
  const filtered=(provider,f)=>extRows.filter(q=>q.provider===provider&&q.university_id===f.universityId&&q.subject===f.subject&&q.topic===f.topic);
  const groups=providers.flatMap(provider=>['uni_nust_net','uni_uet_ecat','uni_fast_nuces'].map(bank=>({university_id:bank,subject:'Mathematics',topic:'Algebra',question_count:2})));
  const prepare=(sql,args=[])=>({bind:(...a)=>prepare(sql,a),first:async()=>db.prepare(sql).get(...args)??null,all:async()=>{if(sql.includes('GROUP BY subject, topic')&&sql.includes('mcq_bank_rollup'))metadataReads++;return {success:true,results:db.prepare(sql).all(...args)};},run:async()=>({success:true,meta:{changes:Number(db.prepare(sql).run(...args).changes)}})});
  const env={DB:{prepare,batch:async ss=>{db.exec('BEGIN');try{const results=[];for(const st of ss)results.push(await st.run());db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}},MCQ_CACHE:{get:async()=>null,put:async()=>{},delete:async()=>{}},FIXTURE_UNIFIED:{
    summary:async()=>({complete:full,groups}),
    counts:async(f)=>providers.map(provider=>({provider,total:filtered(provider,f).length,available:full})),
    rows:async(provider,f,limit,offset)=>{const rows=filtered(provider,f).slice(offset,offset+limit);return corrupt?rows.map(q=>({...q,university_id:'uni_sat'})):rows;}
  }};
  let calls=0;
  const call=async(path,tier,method='GET')=>{
    const r=await worker.fetch(new Request('https://boardly.cfd'+path,{method,headers:{'CF-Connecting-IP':'203.0.114.'+(++calls),...(tier?{Authorization:'Bearer fixture-'+tier}:{})}}),env,{waitUntil(){}});
    return {status:r.status,data:await r.json(),cache:r.headers.get('cache-control')};
  };
  const query='university_id=uni_nust_net&subject=Mathematics&topic=Algebra&chapter_browse=1&linked_mastery=1&limit=200';
  const attempt='11111111-1111-4111-8111-111111111111';
  for(const tier of [undefined,'free','pro'])assert.equal((await call('/api/mcqs?'+query,tier)).status,tier?403:401);
  const inventory=await call('/api/mcqs/topics?university_id=uni_nust_net&mastery=1','max-linked');
  assert.equal(inventory.status,200,JSON.stringify(inventory.data));
  assert.equal(inventory.data.totalMcqs,71); // 32 D1 algebra + 36 external algebra + 3 geometry.
  assert.equal(inventory.data.subjects[0].topics.find(t=>t.topic==='Algebra').count,68);
  const rows=[];
  for(const offset of [0,24,48]){
    const page=await call('/api/mcqs?'+query+'&offset='+offset,'max-linked');
    assert.equal(page.status,200,JSON.stringify(page.data));
    assert.equal(page.data.total,68);
    assert.equal(page.data.mcqs.length,Math.min(24,68-offset));
    rows.push(...page.data.mcqs);
  }
  assert.equal(new Set(rows.map(q=>q.id)).size,68);
  assert.equal(metadataReads,3); // repeated pages reuse bounded native topic rollups
  assert.equal(new Set(rows.map(q=>q.university_id)).size,3);
  for(const provider of providers)assert.ok(rows.some(q=>q.id.startsWith('ext-'+provider+'-')));
  assert.ok(rows.every(q=>q.subject==='Mathematics'&&q.topic==='Algebra'&&q.university_id!=='uni_sat'));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM daily_starter_usage').get().n,0);
  const nativeQuery=query.replace('&linked_mastery=1','');
  const nativeId='77777777-7777-4777-8777-777777777777';
  const native=await call('/api/mcqs/mastery-practice?'+nativeQuery+'&attempt_id='+nativeId,'max-native','POST');
  assert.equal(native.status,200,JSON.stringify(native.data));assert.equal(native.data.total,24);assert.equal(native.data.mcqs.length,24);
  assert.ok(native.data.mcqs.every(q=>q.university_id==='uni_nust_net'));
  const nativeRetry=await call('/api/mcqs/mastery-practice?'+nativeQuery+'&attempt_id='+nativeId,'max-native','POST');
  assert.equal(nativeRetry.status,200);assert.deepEqual(nativeRetry.data.mcqs.map(q=>q.id),native.data.mcqs.map(q=>q.id));
  assert.equal(db.prepare('SELECT tests_started FROM daily_starter_usage WHERE uid=?').get('max-native').tests_started,1);

  const launch=await call('/api/mcqs/mastery-practice?'+query+'&attempt_id='+attempt,'max-linked','POST');
  assert.equal(launch.status,200,JSON.stringify(launch.data));
  assert.equal(launch.data.mcqs.length,24);
  const retry=await call('/api/mcqs/mastery-practice?'+query+'&attempt_id='+attempt,'max-linked','POST');
  assert.equal(retry.status,200,JSON.stringify(retry.data));
  assert.deepEqual(retry.data.mcqs.map(q=>q.id),launch.data.mcqs.map(q=>q.id));
  assert.equal(db.prepare('SELECT tests_started FROM daily_starter_usage WHERE uid=?').get('max-linked').tests_started,1);
  full=false;
  const offline=await call('/api/mcqs/mastery-practice?'+query+'&attempt_id=22222222-2222-4222-8222-222222222222','max-linked','POST');
  assert.equal(offline.status,503);
  full=true;corrupt=true;
  const wrong=await call('/api/mcqs/mastery-practice?'+query+'&attempt_id=33333333-3333-4333-8333-333333333333','max-linked','POST');
  assert.equal(wrong.status,503);
  assert.equal(db.prepare('SELECT tests_started FROM daily_starter_usage WHERE uid=?').get('max-linked').tests_started,1);
  corrupt=false;
  // Change a selected question, then retry the original launch ID. The exact
  // content fingerprint must reject the changed set without a second charge.
  const selected = launch.data.mcqs[0];
  const changed = extRows.find(q=>q.id===selected.id);
  if(changed) changed.question+=' changed'; else db.prepare('UPDATE mcqs SET question=question||? WHERE id=?').run(' changed',selected.id);
  assert.equal((await call('/api/mcqs/mastery-practice?'+query+'&attempt_id='+attempt,'max-linked','POST')).status,409);
  assert.equal(db.prepare('SELECT tests_started FROM daily_starter_usage WHERE uid=?').get('max-linked').tests_started,1);
  const missing=await call('/api/mcqs/mastery-practice?'+query.replace('topic=Algebra','topic=Unrelated')+'&attempt_id=44444444-4444-4444-8444-444444444444','max-linked','POST');
  assert.equal(missing.status,200);assert.equal(missing.data.mcqs.length,0);
  assert.equal(db.prepare('SELECT tests_started FROM daily_starter_usage WHERE uid=?').get('max-linked').tests_started,1);
  // Cached catalogue data is a display aid only: a changed D1 chapter count
  // is caught before serving/charging a practice launch.
  insert.run('new-d1-drift','uni_nust_net','Mathematics','Algebra','Fresh question');
  assert.equal((await call('/api/mcqs/mastery-practice?'+query+'&attempt_id=66666666-6666-4666-8666-666666666666','max-linked','POST')).status,503);
  assert.equal(db.prepare('SELECT tests_started FROM daily_starter_usage WHERE uid=?').get('max-linked').tests_started,1);
  db.prepare('DELETE FROM mcqs WHERE id=?').run('new-d1-drift');
  db.prepare('UPDATE daily_starter_usage SET tests_started=120 WHERE uid=?').run('max-linked');
  assert.equal((await call('/api/mcqs/mastery-practice?'+query+'&attempt_id=55555555-5555-4555-8555-555555555555','max-linked','POST')).status,429);
  db.close();
});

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
  assert.deepEqual({...db.prepare("SELECT tests_started,practice_attempts,questions_solved,ai_tutor_tokens FROM daily_starter_usage WHERE uid='u'").get()},{tests_started:60,practice_attempts:65,questions_solved:86,ai_tutor_tokens:12});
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
      contents=contents.slice(0,at)+`if(['free','pro','plus','max'].includes(user.uid)) return user.uid as PlanTier; `+contents.slice(at);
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
  db.close();
});

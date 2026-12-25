import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { build } from 'esbuild';
import {createAppwriteFixture} from './fixtures/appwrite-mcq-http.mjs';
import {createConvexFixture} from './fixtures/convex-mcq-http.mjs';

const { outputFiles } = await build({
  entryPoints: ['cloudflare/worker.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  define: { 'import.meta.env.DEV': 'false' },
  plugins: [{
    name: 'local-admin-test-fixture',
    setup(plugin) {
      plugin.onResolve({filter:/^@libsql\/client\/web$/},()=>({path:'turso',namespace:'test-turso'}));
      plugin.onLoad({filter:/.*/,namespace:'test-turso'},()=>({contents:`
        export const createClient=(config)=>({
          close(){},
          async transaction(mode){
            if(mode==='write'&&config.authToken==='fixture-read')throw Error('read-only authorization denied');
            const db=globalThis.__boardlyTursoFixture;if(!db)throw Error('Missing Turso fixture');db.exec(mode==='write'?'BEGIN IMMEDIATE':'BEGIN');
            let closed=false;
            return {async execute({sql,args}){const stmt=db.prepare(sql);if(/^SELECT/i.test(sql))return {rows:stmt.all(...args),rowsAffected:0};return {rows:[],rowsAffected:Number(stmt.run(...args).changes)}},async commit(){db.exec('COMMIT');closed=true},async rollback(){if(!closed){db.exec('ROLLBACK');closed=true}},close(){}};
          }
        });
      `}));
      plugin.onResolve({ filter: /^pg$/ }, () => ({path:'pg',namespace:'test-pg'}));
      plugin.onLoad({filter:/.*/,namespace:'test-pg'},()=>({contents: `
        export class Client {
          constructor(options){this.db=globalThis.__boardlyUnifiedPgFixture?.[options.connectionString]}
          async connect(){if(!this.db)throw Error('PG test fixture missing')}
          async query(sql,values){const r=await this.db.query(sql,values||[]);return {rows:r.rows,rowCount:r.affectedRows??r.rows.length}}
          async end(){}
        }
      `}));
      plugin.onResolve({filter:/firestoreRestAdmin$/}, ({importer})=>importer.endsWith('/cloudflare/worker.ts')?{path:'direct-auth',namespace:'test-auth'}:undefined);
      plugin.onResolve({filter:/adminSessionStrict$/}, ({importer})=>importer.endsWith('/cloudflare/worker.ts')?{path:'strict-session',namespace:'test-auth'}:undefined);
      plugin.onLoad({filter:/.*/,namespace:'test-auth'},({path})=>({contents:path==='direct-auth'?`
        export const DEFAULT_FIREBASE_PROJECT_ID='fixture';
        export const verifyFirebaseIdToken=async header=>header==='Bearer local-test-admin'?{uid:'test-admin',emailVerified:true,authTime:100}:null;
        export const isD1UserSessionVerified=async()=>true;
      `:`export const readStrictAdminSession=async(_db,token)=>({status:token?.uid==='test-admin'?'verified':'denied'});`}));
      plugin.onResolve({ filter: /adminRoleGate$/ }, () => ({ path: 'admin', namespace: 'test-roles' }));
      plugin.onLoad({ filter: /.*/, namespace: 'test-roles' }, () => ({ contents: `
        export const enforceAdminOrSuperAdminGate = async () => ({ ok: false });
        export const handleSuperAdminAndExtraAdminRoutes = async () => null;
        export const requireAdmin = async ({ request }) =>
          request.headers.get('Authorization') === 'Bearer local-test-admin'
            ? { ok: true, caller: { uid: 'test-admin', admin: true } }
            : { ok: false };
      ` }));
    },
  }],
});
const { default: worker } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

test('imports are visible in university counts, topics, and student draws immediately', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE universities(id TEXT PRIMARY KEY, slug TEXT, name TEXT, logo_url TEXT, sort_order INTEGER, mcq_count INTEGER, is_live INTEGER, created_at TEXT);
    CREATE TABLE mcqs(id TEXT PRIMARY KEY, university_id TEXT, subject TEXT, topic TEXT, question TEXT, option_a TEXT, option_b TEXT, option_c TEXT, option_d TEXT, correct_answer TEXT, explanation TEXT, difficulty TEXT, created_at TEXT);
  `);
  const prepare = (query, params = []) => ({
    bind: (...args) => prepare(query, args),
    first: async () => db.prepare(query).get(...params) ?? null,
    all: async () => ({ success: true, results: db.prepare(query).all(...params) }),
    run: async () => ({ success: true, meta: db.prepare(query).run(...params) }),
  });
  const env = { DB: { prepare, batch: async statements => Promise.all(statements.map(s => s.run())) } };
  const ctx = { waitUntil: () => {} };
  const call = (path, init) => worker.fetch(new Request('https://boardly.cfd' + path, init), env, ctx);
  const read = async (path) => {
    const res = await call(path);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('cache-control'), 'no-store', path);
    return res.json();
  };
  const upload = async (id, row, admin = false) => call('/api/mcqs/import-chunk', {
    method: 'POST',
    headers: admin ? { Authorization: 'Bearer local-test-admin' } : {},
    body: JSON.stringify({ university_id: id, rows: [{
      id: row.id, question: row.stem, subject: row.subject, topic: row.topic,
      option_a: 'First', option_b: 'Second', option_c: 'Third', option_d: 'Fourth',
      correct_answer: 'A',
    }] }),
  });
  for (const bank of [
    { id: 'uni_iba_karachi', slug: 'iba-karachi', alias: 'iba', name: 'IBA Karachi', subject: 'Analytical Reasoning' },
    { id: 'uni_nust_net', slug: 'nust-net', alias: 'nust', name: 'NUST (NET)', subject: 'Physics' },
  ]) {
    db.prepare("INSERT OR IGNORE INTO universities VALUES (?, ?, ?, '', 0, 0, 0, '')").run(bank.id, bank.slug, bank.name);
    const row = { id: bank.id + '_import', stem: 'Imported question', subject: bank.subject, topic: 'New topic' };
    const questions = '/api/mcqs?university=' + bank.alias;
    const topics = '/api/mcqs/topics?university_id=' + bank.id;
    assert.equal((await read('/api/universities')).universities.find(u => u.id === bank.id).mcq_count, 0);
    assert.equal((await read(topics)).totalMcqs, 0);
    assert.equal((await read(questions)).total, 0);
    assert.equal((await upload(bank.id, row)).status, 403);
    const response = await upload(bank.id, row, true);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).universityMcqCount, 1);
    assert.equal((await read('/api/universities')).universities.find(u => u.id === bank.id).mcq_count, 1);
    assert.equal((await read(topics)).totalMcqs, 1);
    assert.equal((await read(questions)).mcqs[0].question, row.stem);
    const sampled = await read(questions + '&sampling=fresh&subject=' + encodeURIComponent(bank.subject));
    assert.equal(sampled.mcqs[0].id, row.id);
    assert.equal(sampled.mcqs[0].correct_answer, undefined, 'normal student draw still hides answers');
    assert.equal((await upload(bank.id, { ...row, stem: 'Replaced without count change', topic: 'Renamed topic' }, true)).status, 200);
    assert.equal((await read(topics)).subjects[0].topics[0].topic, 'Renamed topic');
    assert.equal((await read(questions)).mcqs[0].question, 'Replaced without count change');
  }
});

test('same ordinary university routes distribute imports across seven configured databases and verify answer IDs', async t => {
  const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
  const {readFileSync}=await import('node:fs');
  const pg={neon:new PGlite(),supabase:new PGlite()};
  globalThis.__boardlyUnifiedPgFixture=pg;
  for(const [provider,engine] of Object.entries(pg)){
    for(const f of ['0001_mcq_schema.sql','0002_external_bank_runtime.sql','0003_unified_bank.sql'])await engine.exec(readFileSync('cloudflare/mcq-postgres/'+f,'utf8'));
    await engine.exec("UPDATE boardly_mcq.storage_gate SET state='active',provider='"+provider+"'; SET ROLE boardly_mcq_runtime;");
  }
  const db=new DatabaseSync(':memory:');
  t.after(async()=>{db.close();await Promise.all(Object.values(pg).map(x=>x.close()));delete globalThis.__boardlyUnifiedPgFixture;});
  db.exec(`
   CREATE TABLE universities(id TEXT PRIMARY KEY,slug TEXT,name TEXT,logo_url TEXT,sort_order INTEGER,mcq_count INTEGER,is_live INTEGER,created_at TEXT);
   CREATE TABLE mcqs(id TEXT PRIMARY KEY,university_id TEXT,university_slug TEXT,import_batch_id TEXT,subject TEXT,topic TEXT,question TEXT,option_a TEXT,option_b TEXT,option_c TEXT,option_d TEXT,correct_answer TEXT,explanation TEXT,difficulty TEXT,created_at TEXT);
   CREATE TABLE mcq_reports(id TEXT,status TEXT);CREATE TABLE imports(created_at TEXT);
   INSERT INTO universities VALUES('uni_nust_net','nust-net','NUST','','0',1,1,'');
   INSERT INTO mcqs VALUES('existing-id','uni_nust_net','nust-net','','Math','Algebra','Original question','A','B','C','D','D','Old explanation','medium','2026-12-23');
  `);
  const prepare=(query,params=[])=>({bind:(...args)=>prepare(query,args),first:async()=>db.prepare(query).get(...params)??null,all:async()=>({success:true,results:db.prepare(query).all(...params)}),run:async()=>({success:true,meta:db.prepare(query).run(...params)})});
  const env={DB:{prepare,batch:async stmts=>Promise.all(stmts.map(s=>s.run()))},MCQ_UNIFIED:'1',MCQ_D1_IMPORT_DAILY_CAP:'1000',MCQ_NEON_HYPERDRIVE:{connectionString:'neon'},MCQ_SUPABASE_HYPERDRIVE:{connectionString:'supabase'}};
  const ctx={waitUntil(){}};
  async function call(path,method='GET',body,admin=false){
    const r=await worker.fetch(new Request('https://boardly.cfd'+path,{method,headers:{...(admin?{Authorization:'Bearer local-test-admin',Origin:'https://boardly.cfd'}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),env,ctx);
    const data=await r.json();return {status:r.status,data}
  }
  const rows=Array.from({length:100},(_,i)=>({subject:'Math',topic:'Algebra',question:'Synthetic '+i,option_a:'A',option_b:'B',option_c:'C',option_d:'D',correct_answer:'B',explanation:'Synthetic explanation',difficulty:'medium'}));
  const body={university_id:'uni_nust_net',storage_mode:'unified-v1',batch_id:'real-worker-fixture',chunk_offset:0,rows};
  assert.equal((await call('/api/mcqs/import-chunk','POST',body)).status,403);
  const imported=await call('/api/mcqs/import-chunk','POST',body,true);
  assert.equal(imported.status,200,JSON.stringify(imported.data));assert.deepEqual(imported.data.storage,{d1:20,neon:40,supabase:40});assert.equal(imported.data.universityMcqCount,101);
  assert.equal((await call('/api/mcqs/import-chunk','POST',body,true)).data.universityMcqCount,101);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM mcqs').get().n,21);
  assert.equal(db.prepare("SELECT question FROM mcqs WHERE id='existing-id'").get().question,'Original question');
  const universities=await call('/api/universities');assert.equal(universities.data.universities.find(u=>u.id==='uni_nust_net').mcq_count,101);
  const topics=await call('/api/mcqs/topics?university_id=uni_nust_net');assert.equal(topics.data.totalMcqs,101);
  assert.equal((await call('/api/mcqs?university_id=uni_nust_net&subject=Math&topic=Algebra&chapter_browse=1&limit=24&include_answers=1')).status,401);
  const all=[];
  for(let offset=0;offset<101;offset+=24){const r=await call('/api/mcqs?university_id=uni_nust_net&subject=Math&topic=Algebra&limit=24&offset='+offset+'&include_answers=1');assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.total,101);all.push(...r.data.mcqs)}
  assert.equal(all.length,101);assert.equal(new Set(all.map(r=>r.id)).size,101);assert.ok(all.every(r=>r.university_id==='uni_nust_net'));
  const fresh=await call('/api/mcqs?university=nust&sampling=fresh&limit=100');assert.equal(fresh.status,200);assert.equal(new Set(fresh.data.mcqs.map(q=>q.id)).size,100);assert.ok(fresh.data.mcqs.every(q=>q.correct_answer===undefined));
  const check=await call('/api/mcqs/verify','POST',{questionIds:all.map(q=>q.id)});assert.equal(check.status,200,JSON.stringify(check.data));assert.equal(Object.keys(check.data.results).length,101);assert.equal(check.data.results['existing-id'].correctAnswer,'D');
  const health=await call('/api/mcqs/health');assert.equal(health.data.totalMcqs,101);assert.equal(health.data.bySubject.Math,101);
  const status=await call('/api/mcqs/storage-status');assert.equal(status.data.total,101);assert.deepEqual(status.data.stores.map(x=>x.total),[21,40,40]);
  const exportPage=await call('/api/mcqs/export?university_id=uni_nust_net&limit=120','GET',undefined,true);assert.equal(exportPage.data.mcqs.length,101);
  const ext=all.find(q=>q.id.startsWith('ext-neon-q-'));
  const edit=await call('/api/mcqs/'+ext.id,'PATCH',{question:'Edited'},true);assert.equal(edit.status,200,JSON.stringify(edit.data));assert.equal(edit.data.mcq.id,ext.id);
  const turso=new DatabaseSync(':memory:');
  turso.exec(readFileSync('cloudflare/mcq-turso/0001_unified_mcqs.sql','utf8'));
  globalThis.__boardlyTursoFixture=turso;t.after(()=>{turso.close();delete globalThis.__boardlyTursoFixture});
  env.MCQ_TURSO_DATABASE_URL='https://boardly-mcq-bank-shsvirtualadmin-wq.aws-ap-southeast-1.turso.io';env.MCQ_TURSO_READ_TOKEN='fixture-read';env.MCQ_TURSO_WRITE_TOKEN='fixture-write';
  env.MCQ_TURSO_PREFLIGHT='1';
  const stageStatus=await call('/api/mcqs/storage-status');assert.equal(stageStatus.data.tursoPreflight,'passed');assert.equal(stageStatus.data.total,101);
  assert.equal(turso.prepare('SELECT COUNT(*) n FROM mcq_banks').get().n,0);
  turso.exec("UPDATE storage_gate SET state='active'");env.MCQ_TURSO_PREFLIGHT='0';env.MCQ_TURSO_ENABLED='1';
  const newRows=rows.map(r=>({...r,question:r.question+' 4th store'}));
  const fourth=await call('/api/mcqs/import-chunk','POST',{...body,batch_id:'fourth-worker-fixture',rows:newRows},true);
  assert.equal(fourth.status,200,JSON.stringify(fourth.data));assert.deepEqual(fourth.data.storage,{d1:20,neon:20,supabase:20,turso:40});
  assert.equal(fourth.data.universityMcqCount,201);
  const fourStatus=await call('/api/mcqs/storage-status');
  assert.deepEqual(fourStatus.data.stores.map(s=>s.total),[41,60,60,40]);assert.equal(fourStatus.data.total,201);
  const tursoDraw=await call('/api/mcqs?university=nust&sampling=fresh&limit=200');assert.equal(tursoDraw.status,200);assert.equal(tursoDraw.data.total,201);
  const question=tursoDraw.data.mcqs.find(q=>q.id.startsWith('ext-turso-q-'));assert.ok(question);assert.equal(question.correct_answer,undefined);
  const tursoCheck=await call('/api/mcqs/verify','POST',{questionIds:[question.id]});assert.equal(tursoCheck.data.results[question.id].correctAnswer,'B');
  const tursoEdit=await call('/api/mcqs/'+question.id,'PATCH',{question:'Turso edit'},true);assert.equal(tursoEdit.status,200);assert.equal(tursoEdit.data.mcq.id,question.id);
  // Previous manifest remains unchanged after the fourth provider is enabled.
  // Retry an unchanged pre-fourth chunk after a lost response, not edited data.
  const exportedFour=await call('/api/mcqs/export?university_id=uni_nust_net&limit=220','GET',undefined,true);
  assert.equal(exportedFour.data.mcqs.length,201);assert.ok(exportedFour.data.mcqs.some(q=>q.id===question.id));
  pg.aiven=new PGlite();
  for(const f of ['0001_mcq_schema.sql','0002_aiven_runtime.sql','0003_unified_bank.sql'])await pg.aiven.exec(readFileSync('cloudflare/mcq-postgres/'+f,'utf8'));
  await pg.aiven.exec("UPDATE boardly_mcq.storage_gate SET provider='aiven'; SET ROLE boardly_mcq_runtime;");
  env.MCQ_AIVEN_HYPERDRIVE={connectionString:'aiven'};
  env.MCQ_AIVEN_PREFLIGHT='1';
  const fifthStage=await call('/api/mcqs/storage-status');
  assert.equal(fifthStage.data.aivenPreflight,'passed');assert.equal(fifthStage.data.total,201);assert.equal(fifthStage.data.stores.length,4);
  await pg.aiven.exec("RESET ROLE; UPDATE boardly_mcq.storage_gate SET state='active'; SET ROLE boardly_mcq_runtime;");
  env.MCQ_AIVEN_PREFLIGHT='0';env.MCQ_AIVEN_ENABLED='1';
  const fifthRows=rows.map(r=>({...r,question:r.question+' Fifth store'}));
  const fifthBody={...body,batch_id:'fifth-worker-fixture',rows:fifthRows};
  const fifth=await call('/api/mcqs/import-chunk','POST',fifthBody,true);
  assert.equal(fifth.status,200,JSON.stringify(fifth.data));
  assert.deepEqual(fifth.data.storage,{d1:20,neon:20,supabase:20,turso:20,aiven:20});
  assert.equal(fifth.data.universityMcqCount,301);
  assert.equal((await call('/api/mcqs/import-chunk','POST',fifthBody,true)).data.universityMcqCount,301);
  const fiveStatus=await call('/api/mcqs/storage-status');
  assert.deepEqual(fiveStatus.data.stores.map(s=>[s.provider,s.total]),[['d1',61],['neon',80],['supabase',80],['turso',60],['aiven',20]]);
  const exportedFive=await call('/api/mcqs/export?university_id=uni_nust_net&limit=350','GET',undefined,true);
  assert.equal(exportedFive.data.mcqs.length,301);assert.equal(new Set(exportedFive.data.mcqs.map(q=>q.id)).size,301);
  const aivenQ=exportedFive.data.mcqs.find(q=>q.id.startsWith('ext-aiven-q-'));assert.ok(aivenQ);
  const aivenVerification=await call('/api/mcqs/verify','POST',{questionIds:[aivenQ.id]});assert.equal(aivenVerification.data.results[aivenQ.id].correctAnswer,'B');
  const aivenEdit=await call('/api/mcqs/'+aivenQ.id,'PATCH',{question:'Aiven edit'},true);assert.equal(aivenEdit.status,200);assert.equal(aivenEdit.data.mcq.id,aivenQ.id);
  assert.equal((await call('/api/mcqs/health')).data.totalMcqs,301);
  assert.equal(db.prepare("SELECT question FROM mcqs WHERE id='existing-id'").get().question,'Original question');

  // Actual Boardly HTTP adapter code through the normal Worker entrypoints; only
  // remote provider HTTP is simulated (provider-specific SDK/contract tests are separate).
  const conv=createConvexFixture(),app=createAppwriteFixture(),originalFetch=globalThis.fetch;
  globalThis.fetch=async(input,init)=>{const host=new URL(String(input)).hostname;if(host.endsWith('.convex.site'))return conv.fetcher(input,init);if(host.endsWith('.cloud.appwrite.io'))return app.fetcher(input,init);throw Error('Unexpected external network request in fixture.');};
  t.after(()=>{globalThis.fetch=originalFetch;});
  Object.assign(env,conv.env,{MCQ_CONVEX_ENABLED:'0'},app.env,{MCQ_APPWRITE_ENABLED:'0',MCQ_APPWRITE_PREFLIGHT:'1'});
  delete env.MCQ_APPWRITE_WRITE_KEY;
  const stageSeven=await call('/api/mcqs/storage-status');assert.equal(stageSeven.data.convexPreflight,'passed');assert.equal(stageSeven.data.appwritePreflight,'passed');assert.equal(stageSeven.data.total,301);assert.equal(stageSeven.data.stores.length,5);
  assert.equal(conv.records.size,0);assert.equal(app.records.size,0);
  conv.activate();env.MCQ_CONVEX_ENABLED='1';env.MCQ_CONVEX_PREFLIGHT='0';env.MCQ_APPWRITE_ENABLED='1';env.MCQ_APPWRITE_PREFLIGHT='0';env.MCQ_APPWRITE_WRITE_KEY=app.env.MCQ_APPWRITE_WRITE_KEY;
  env.MCQ_CONVEX_IMPORT_MONTHLY_CAP='5';env.MCQ_APPWRITE_IMPORT_MONTHLY_CAP='5';
  const beforeSeven=await call('/api/mcqs/storage-status');assert.equal(beforeSeven.data.total,301);assert.deepEqual(beforeSeven.data.stores.slice(-2).map(x=>[x.provider,x.total]),[['convex',0],['appwrite',0]]);
  const sevenBody={...body,batch_id:'seven-worker-fixture',rows:rows.map(r=>({...r,question:r.question+' seven-store'}))};
  const seven=await call('/api/mcqs/import-chunk','POST',sevenBody,true);assert.equal(seven.status,200,JSON.stringify(seven.data));assert.deepEqual(seven.data.storage,{d1:20,neon:15,supabase:15,turso:20,aiven:20,convex:5,appwrite:5});assert.equal(seven.data.universityMcqCount,401);
  assert.equal(conv.records.size,5);assert.equal(app.records.size,5);
  env.MCQ_CONVEX_IMPORT_MONTHLY_CAP='0';env.MCQ_APPWRITE_IMPORT_MONTHLY_CAP='0';
  const retry=await call('/api/mcqs/import-chunk','POST',sevenBody,true);assert.deepEqual(retry.data.storage,seven.data.storage);assert.equal(retry.data.universityMcqCount,401);
  assert.equal((await call('/api/mcqs/import-chunk','POST',{...sevenBody,rows:sevenBody.rows.map((r,i)=>i===1?{...r,question:'conflicting payload'}:r)},true)).status,409);
  env.MCQ_CONVEX_IMPORT_MONTHLY_CAP='5';env.MCQ_APPWRITE_IMPORT_MONTHLY_CAP='5';
  const capped=await call('/api/mcqs/import-chunk','POST',{...body,batch_id:'capped-worker-fixture',rows:rows.map(r=>({...r,question:r.question+' cap'}))},true);
  assert.equal(capped.status,200,JSON.stringify(capped.data));assert.deepEqual(capped.data.storage,{d1:20,neon:20,supabase:20,turso:20,aiven:20,convex:0,appwrite:0});assert.equal(capped.data.universityMcqCount,501);
  const statusSeven=await call('/api/mcqs/storage-status');assert.equal(statusSeven.data.total,501);assert.equal(statusSeven.data.stores.length,7);assert.ok(statusSeven.data.stores.every(r=>r.available));
  const student=await call('/api/mcqs?university=nust&sampling=fresh&limit=2000');assert.equal(student.status,200,JSON.stringify(student.data));assert.equal(student.data.total,501);assert.ok(student.data.mcqs.every(q=>q.correct_answer===undefined&&q.explanation===undefined));
  const exportedSeven=await call('/api/mcqs/export?university_id=uni_nust_net&limit=1000','GET',undefined,true);assert.equal(exportedSeven.status,200,JSON.stringify(exportedSeven.data));assert.equal(exportedSeven.data.mcqs.length,501);assert.equal(new Set(exportedSeven.data.mcqs.map(r=>r.id)).size,501);
  const cvq=exportedSeven.data.mcqs.find(q=>q.id.startsWith('ext-convex-q-')),apq=exportedSeven.data.mcqs.find(q=>q.id.startsWith('ext-appwrite-q-'));
  assert.ok(cvq&&apq);const verified=await call('/api/mcqs/verify','POST',{questionIds:[cvq.id,apq.id]});assert.equal(verified.data.results[cvq.id].correctAnswer,'B');assert.equal(verified.data.results[apq.id].correctAnswer,'B');
  assert.equal((await call('/api/mcqs/'+cvq.id,'PATCH',{question:'Updated Convex'},true)).data.mcq.id,cvq.id);
  assert.equal((await call('/api/mcqs/'+apq.id,'PATCH',{question:'Updated Appwrite'},true)).data.mcq.id,apq.id);
  const over=Array.from({length:101},(_,i)=>'ext-convex-q-'+i.toString(16).padStart(32,'0'));
  const mixed=[aivenQ.id,...over];const failBulk=await call('/api/mcqs/bulk-delete','POST',{ids:mixed},true);assert.equal(failBulk.status,400,JSON.stringify(failBulk.data));
  const still=await call('/api/mcqs/verify','POST',{questionIds:[aivenQ.id]});assert.ok(still.data.results[aivenQ.id],'oversized mixed delete must not touch existing Aiven ID');
  db.prepare("INSERT INTO universities VALUES ('uni_fast','fast','FAST','',0,0,0,'')").run();
  const failMove=await call('/api/mcqs/move','POST',{ids:mixed,to_university_id:'uni_fast'},true);assert.equal(failMove.status,400,JSON.stringify(failMove.data));
  const moved=await call('/api/mcqs/move','POST',{ids:[cvq.id,apq.id],to_university_id:'uni_fast'},true);assert.equal(moved.status,200,JSON.stringify(moved.data));
  const fast=await call('/api/mcqs?university_id=uni_fast&limit=20');assert.equal(fast.data.total,2);assert.deepEqual(new Set(fast.data.mcqs.map(q=>q.id)),new Set([cvq.id,apq.id]));
  assert.equal((await call('/api/mcqs/bulk-delete','POST',{ids:[cvq.id,apq.id]},true)).status,200);
  assert.equal(conv.records.size,4);assert.equal(app.records.size,4);
  assert.equal((await call('/api/mcqs/health')).data.totalMcqs,499);
  assert.equal(db.prepare("SELECT question FROM mcqs WHERE id='existing-id'").get().question,'Original question');

});

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { build } from 'esbuild';
import { drawD1McqFallback } from '../cloudflare/d1McqSample.ts';

const worker = readFileSync(new URL('../cloudflare/worker.ts', import.meta.url), 'utf8');

test('fresh SQL chooses distinct individual rows from the full filtered bank', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE mcqs(id TEXT PRIMARY KEY, university_id TEXT, subject TEXT, topic TEXT, created_at INTEGER)');
  const insert = db.prepare('INSERT INTO mcqs VALUES (?, ?, ?, ?, ?)');
  for (let i = 0; i < 1600; i++) {
    insert.run(String(i), i < 1500 ? 'nust' : 'other', 'Physics', i % 2 ? 'General' : 'Mixed', i);
  }
  // Execute the helper called by the live route's sparse-filter fallback.
  // Do not scrape a stale inline SQL string from worker.ts.
  assert.match(worker, /drawD1McqFallback<D1McqRow>\(env.DB, selectCols, whereSql, binds, d1Slice.limit\)/);
  const adapter={prepare(sql){return {args:[],bind(...args){this.args=args;return this;},async all(){return {results:db.prepare(sql).all(...this.args)};}};}};
  const where='WHERE university_id = ? AND subject = ? COLLATE NOCASE AND topic = ? COLLATE NOCASE';
  const select=(uni,subject,topic,count)=>drawD1McqFallback(adapter,'id, university_id, topic',where,[uni,subject,topic],count);

  for (const topic of ['General', 'Mixed']) {
    const first = await select('nust', 'PHYSICS', topic.toLowerCase(), 100);
    const second = await select('nust', 'Physics', topic, 100);
    assert.equal(first.length, 100);
    assert.equal(new Set(first.map(q => q.id)).size, 100);
    assert.ok(first.every(q => q.university_id === 'nust' && q.topic === topic));
    assert.ok(first.some(q => Number(q.id) < 200), 'draw includes older individual rows');
    assert.ok(first.some(q => Number(q.id) > 1300), 'draw includes newer individual rows');
    const firstIds = new Set(first.map(q => q.id));
    assert.ok(second.filter(q => firstIds.has(q.id)).length < 70, 'independent draws do not repeat a large fixed block');
  }

  assert.deepEqual(await select('nust', 'Physics', 'missing', 100), []);
  db.close();
});

test('student question lists and random draws both avoid stale caches', () => {
  const list = worker.slice(worker.indexOf('// GET /api/mcqs (live indexed reads'), worker.indexOf('// POST /api/mcqs — Add single'));
  assert.match(list, /return jsonResponse\(responsePayload, 200, \{ \.\.\.cors, 'Cache-Control': mastery \? 'private, no-store' : 'no-store' \}\)/);
  assert.doesNotMatch(list, /getWorkerCached|setWorkerCached|matchEdgeCache/);
  assert.match(list, /hasMore: !isRandom && offset \+ mcqs\.length < total/);
});

const mocks = {
  '../lib/firebase': 'export const auth = {};',
  './streakEngine': 'export const recordCompletedPracticeForStreak = () => {};',
  './boardlyStreakService': 'export const trackStreakBatch = () => {};',
  '../components/ui/UniversityLogoBox': ['primeUniversityLogoCache', 'markUniversityLogoCached',
    'normalizeUniversityLogoUrl', 'clearFailedUniversityLogoCache', 'rememberUniversityLogoUrls',
    'getRememberedUniversityLogoUrl', 'preloadUniversityLogosInBatches']
    .map(name => `export const ${name} = () => {};`).join('\n'),
};

const { outputFiles } = await build({
  entryPoints: ['src/services/universityMcqService.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  define: { 'import.meta.env.DEV': 'false' },
  plugins: [{
    name: 'university-service-test-mocks',
    setup(plugin) {
      plugin.onResolve({ filter: /firebase|streakEngine|boardlyStreakService|UniversityLogoBox/ }, ({ path }) =>
        Object.hasOwn(mocks, path) ? { path, namespace: 'mcq-test-stub' } : undefined);
      plugin.onLoad({ filter: /.*/, namespace: 'mcq-test-stub' }, ({ path }) => ({ contents: mocks[path] }));
    },
  }],
});
const service = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

test('client opts into fresh sampling without list pagination and preserves explicit topics', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    calls.push({ params: new URL(String(path), 'https://boardly.invalid').searchParams, options });
    return Response.json({ total: 0, mcqs: [] });
  });
  await service.fetchMcqs({ university_id: 'nust', topic: 'General', offset: 22, sampling: 'fresh' });
  await service.fetchMcqs({ university_id: 'nust', topic: 'Mixed', sampling: 'fresh' });
  await service.fetchMcqs({ university_id: 'nust', topic: 'all topics', sampling: 'fresh' });
  await service.fetchMcqs({ university_id: 'nust', topic: 'General', offset: 22 });

  assert.deepEqual(calls.map(({ params }) => [...params]), [
    [['sampling', 'fresh'], ['university_id', 'nust'], ['topic', 'General']],
    [['sampling', 'fresh'], ['university_id', 'nust'], ['topic', 'Mixed']],
    [['sampling', 'fresh'], ['university_id', 'nust']],
    [['university_id', 'nust'], ['offset', '22']],
  ]);
  assert.ok(calls.every(({ options }) => options.cache === 'no-store'));
});

test('verification chunks large tests and never fabricates answer A from malformed keys', async t => {
  const sizes = [];
  t.mock.method(globalThis, 'fetch', async (_path, options) => {
    const { questionIds } = JSON.parse(options.body);
    sizes.push(questionIds.length);
    const results = Object.fromEntries(questionIds.map(id => [id, { correctIndex: 2 }]));
    if (questionIds.includes('q0')) {
      results.q0 = { explanation: 'missing fields' };
      results.q1 = { correctAnswer: 'C', correctIndex: 0 };
      results.q2 = { correctAnswer: ' x ', correctIndex: 0 };
      results.q3 = { correctIndex: 5 };
      results.q4 = { correctAnswer: ' d ' };
      results.notRequested = { correctIndex: 0 };
    }
    return Response.json({ results });
  });
  const result = await service.verifyMcqAnswers(Array.from({ length: 200 }, (_, i) => `q${i}`));
  assert.deepEqual(sizes.sort((a, b) => a - b), [20, 90, 90]);
  for (const id of ['q0', 'q1', 'q2', 'q3', 'notRequested']) assert.equal(result[id], undefined);
  assert.deepEqual(result.q4, { correctIndex: 3, correctAnswer: 'D', explanation: '' });
  assert.deepEqual(result.q199, { correctIndex: 2, correctAnswer: 'C', explanation: '' });
});

test('returning to the same bank reads newly imported topics instead of cached inventory', async t => {
  let topics = [{ topic: 'Existing topic', count: 1 }];
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_path, options) => {
    assert.equal(options.cache, 'no-store');
    return Response.json({ subjects: [{ subject: 'English', count: topics.length, topics }] });
  });
  const read = () => service.fetchUniversityTopics('uni_iba_karachi');
  assert.equal((await read()).subjects[0].total, 1);
  topics = [...topics, { topic: 'Imported topic', count: 1 }];
  const next = await Promise.all([read(), read()]);
  assert.equal(fetchMock.mock.callCount(), 2, 'duplicates in flight are still deduplicated');
  assert.ok(next.every(result => result.subjects[0].topics.some(topic => topic.topic === 'Imported topic')));
});

test('unified admin import uses stable batch and preserves offset when a response is lost', async t => {
  const requests=[]; let fail=true;
  t.mock.method(globalThis,'fetch',async(_path,options)=>{
    const body=JSON.parse(options.body);requests.push(body);
    if(body.chunk_offset===100&&fail){fail=false;throw Error('lost response');}
    const n=body.rows.length;
    return Response.json({success:true,universityId:body.university_id,importedCount:n,failed:0,storage:{d1:0,neon:Math.ceil(n/2),supabase:Math.floor(n/2)}});
  });
  const row={rowIndex:1,subject:'Math',topic:'Algebra',question:'Synthetic',option_a:'A',option_b:'B',option_c:'C',option_d:'D',correct_answer:'A',difficulty:'medium',explanation:''};
  const state={universityId:'uni_nust_net',storageMode:'unified-v1',defaultSubject:'Math',defaultTopic:'Algebra',rows:Array.from({length:110},(_,i)=>({...row,rowIndex:i+1,question:'Synthetic '+i})),nextRowOffset:0,importedCount:0,failedCount:0,errors:[]};
  const partial=await service.runChunkedMcqImport({state,chunkSize:100});
  assert.equal(partial.completed,false);assert.equal(partial.state.nextRowOffset,100);assert.equal(partial.state.importedCount,100);
  const complete=await service.runChunkedMcqImport({state:partial.state,chunkSize:100});
  assert.equal(complete.completed,true);assert.deepEqual(complete.state.storage,{d1:0,neon:55,supabase:55});
  assert.equal(requests[0].storage_mode,'unified-v1');assert.equal(requests[0].batch_id,requests[1].batch_id);assert.deepEqual(requests[1],requests[2]);
});

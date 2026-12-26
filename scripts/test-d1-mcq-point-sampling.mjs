import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const {outputFiles}=await build({entryPoints:['cloudflare/d1McqSample.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {probeD1McqSample,drawD1McqFallback}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
const db=new DatabaseSync(':memory:');
db.exec('CREATE TABLE mcqs(id TEXT PRIMARY KEY, university_id TEXT, subject TEXT, topic TEXT, question TEXT); CREATE INDEX idx_mcqs_uni ON mcqs(university_id,subject,topic);');
const insert=db.prepare('INSERT INTO mcqs VALUES (?,?,?,?,?)');
db.exec('BEGIN');
for(let i=1;i<=50000;i++)insert.run(String(i),i%8===0?'nust':'other',i%16===0?'Math':'Physics','Mixed','Question '+i);
db.exec('COMMIT; DELETE FROM mcqs WHERE CAST(id AS INT)%19=0');
let queried=[];
const adapter={
  prepare(sql){
    let args=[];
    return {bind(...values){args=values;return this;}, all:async()=>{queried.push({sql,args});return {results:db.prepare(sql).all(...args)}}};
  },
  async batch(statements){return Promise.all(statements.map(s=>s.all()));},
};
function seeded(seed){return()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296}}
const where='WHERE university_id = ? AND topic = ? COLLATE NOCASE';
const binds=['nust','mixed'];
const count=db.prepare('SELECT COUNT(*) n FROM mcqs '+where).get(...binds).n;
test('point sample preserves complete filters and independent draws, without raw bank scan',async()=>{
  for (let seed=1;seed<=10;seed++){
    queried=[];
    const rows=await probeD1McqSample(adapter,'id,university_id,topic,question',where,binds,count,12,seeded(seed));
    assert.equal(rows.length,12);
    assert.equal(new Set(rows.map(r=>r.id)).size,12);
    assert.ok(rows.every(r=>r.university_id==='nust'&&r.topic==='Mixed'&&!('sample_rid' in r)));
    assert.ok(rows.some(r=>Number(r.id)<25000)&&rows.some(r=>Number(r.id)>25000));
    let probes=0;
    for(const {sql,args} of queried.filter(q=>q.sql.includes('NOT INDEXED'))){
      probes+=args.length-2;
      assert.ok(args.length<=100);
      const plan=db.prepare('EXPLAIN QUERY PLAN '+sql).all(...args).map(p=>p.detail).join(' ');
      assert.match(plan,/SEARCH mcqs USING INTEGER PRIMARY KEY \(rowid=\?\)/);
    }
    assert.ok(probes<=240);
    if(seed===1)console.log('Fixture: '+count+' matching rows; '+probes+' rowid probes, 12 questions returned (plus two endpoint lookups).');
  }
});
test('new rows are immediately eligible; holes and insufficient samples fall back safely',async()=>{
  const bounds=db.prepare('SELECT min(rowid) min,max(rowid) max FROM mcqs').get();
  queried=[];
  assert.equal(await probeD1McqSample(adapter,'id',where,binds,40,12,seeded(99)),null);
  assert.equal(queried.length,0);
  // A stale optimistic count must not return rows from another bank.
  assert.equal(await probeD1McqSample(adapter,'id','WHERE university_id = ?',['missing'],count,12,seeded(99)),null);
  assert.equal(await probeD1McqSample(adapter,'id',where,binds,count,200,seeded(99)),null);
  assert.ok(bounds.max>=50000);
});
test('production cap protects D1 while legacy data and provider gates stay enabled',()=>{
  const conf=readFileSync('wrangler.toml','utf8');
  assert.match(conf,/MCQ_D1_IMPORT_DAILY_CAP = "100"/);
  assert.match(conf,/MCQ_D1_IMPORT_PAUSE_UNTIL = "2026-12-26"/);
  assert.match(conf,/MCQ_UNIFIED = "1"/);
  const worker=readFileSync('cloudflare/worker.ts','utf8');
  assert.match(worker,/probeD1McqSample<D1McqRow>\(env.DB, selectCols, whereSql, binds, d1Total, d1Slice.limit\)/);
  assert.match(worker,/drawD1McqFallback<D1McqRow>\(env.DB, selectCols, whereSql, binds, d1Slice.limit\)/);
  assert.match(readFileSync('cloudflare/d1McqSample.ts','utf8'),/ORDER BY RANDOM\(\) LIMIT \?/);
});

test('case-insensitive subject draw uses existing composite index and returns the same eligible set',async()=>{
  db.exec(`CREATE INDEX idx_mcqs_uni_subject_topic_created_exact ON mcqs(university_id,subject,topic,id); CREATE TABLE mcq_bank_rollup(university_id TEXT,subject TEXT,topic TEXT,difficulty TEXT,question_count INTEGER,PRIMARY KEY(university_id,subject,topic,difficulty)) WITHOUT ROWID;
    UPDATE mcqs SET subject='math' WHERE university_id='nust' AND subject='Math' AND CAST(id AS integer)%32=0;
    INSERT INTO mcq_bank_rollup SELECT university_id,subject,topic,'hard',COUNT(*) FROM mcqs GROUP BY university_id,subject,topic;`);
  const filter='WHERE university_id = ? AND subject = ? COLLATE NOCASE';
  const args=['nust','MATH'];
  const matching=db.prepare('SELECT id FROM mcqs '+filter).all(...args).map(r=>r.id).sort();
  queried=[];
  const rows=await drawD1McqFallback(adapter,'id,university_id,subject',filter,args,matching.length);
  assert.deepEqual(rows.map(r=>r.id).sort(),matching);
  assert.ok(rows.some(r=>r.subject==='Math')&&rows.some(r=>r.subject==='math'));
  assert.equal(queried.length,1);
  const query=queried[0];
  const plan=db.prepare('EXPLAIN QUERY PLAN '+query.sql).all(...query.args).map(r=>r.detail).join(' ');
  assert.match(plan,/SEARCH mcqs USING COVERING INDEX idx_mcqs_uni_subject_topic_created_exact \(university_id=\? AND subject=\?\)/);
  const oldPlan=db.prepare('EXPLAIN QUERY PLAN SELECT id FROM mcqs '+filter+' ORDER BY RANDOM() LIMIT ?').all(...args,24).map(r=>r.detail).join(' ');
  assert.match(oldPlan,/SEARCH mcqs USING COVERING INDEX idx_mcqs_uni_subject_topic_created_exact \(university_id=\?\)/);
  const a=await drawD1McqFallback(adapter,'id',filter,args,24);
  const b=await drawD1McqFallback(adapter,'id',filter,args,24);
  assert.equal(new Set(a.map(x=>x.id)).size,24);
  assert.equal(new Set(b.map(x=>x.id)).size,24);
  assert.notDeepEqual(a.map(x=>x.id).sort(),b.map(x=>x.id).sort());
  // An incomplete rollup cannot produce fake zero or a short sample.
  db.exec("DELETE FROM mcq_bank_rollup WHERE university_id='nust' AND lower(subject)='math'");
  queried=[];
  const recovered=await drawD1McqFallback(adapter,'id,university_id,subject',filter,args,24);
  assert.equal(recovered.length,24);
  assert.ok(recovered.every(x=>x.university_id==='nust'&&x.subject.toLowerCase()==='math'));
  assert.equal(queried.length,2);
  // Other scope shapes retain the original exact query.
  queried=[];
  const generic=await drawD1McqFallback(adapter,'id',where,binds,12);
  assert.equal(generic.length,12);
  assert.equal(queried.length,1);
  assert.ok(!queried[0].sql.includes('mcq_bank_rollup'));
});

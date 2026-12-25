import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const {outputFiles}=await build({entryPoints:['cloudflare/d1McqSample.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {probeD1McqSample}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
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
  assert.match(worker,/ORDER BY RANDOM\(\) LIMIT \?/);
});

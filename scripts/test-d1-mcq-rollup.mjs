import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { MCQ_ROLLUP_MIGRATION, ensureMcqRollup } from '../cloudflare/mcqRollup.ts';

const migration=readFileSync(new URL('../cloudflare/migrations/0024_mcq_rollup.sql',import.meta.url),'utf8');
const worker=readFileSync(new URL('../cloudflare/worker.ts',import.meta.url),'utf8');
function fixture(n = 43194) {
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE mcqs(id TEXT PRIMARY KEY, university_id TEXT NOT NULL, subject TEXT NOT NULL, topic TEXT NOT NULL, difficulty TEXT NOT NULL, explanation TEXT, created_at TEXT);
 CREATE INDEX idx_mcqs_university_id ON mcqs(university_id);
 CREATE INDEX idx_mcqs_uni_sub_top ON mcqs(university_id,subject,topic);`);
 const insert=db.prepare('INSERT INTO mcqs VALUES(?,?,?,?,?,?,?)');
 db.exec('BEGIN');
 for(let i=0;i<n;i++)insert.run('q'+i,'uni_'+i%37,'subject_'+i%5,'topic_'+i%31,['easy','medium','hard'][i%3],i%13?'Explanation':' ','2026-12-23T10:00:00Z');
 db.exec('COMMIT');
 return db;
}
const raw = db => db.prepare(`SELECT university_id, subject, topic, difficulty, COUNT(*) AS question_count, SUM(CASE WHEN TRIM(COALESCE(explanation,'')) = '' THEN 1 ELSE 0 END) AS missing_count FROM mcqs GROUP BY university_id, subject, topic, difficulty ORDER BY university_id,subject,topic,difficulty`).all();
const rollup = db => db.prepare('SELECT university_id,subject,topic,difficulty,question_count,missing_count FROM mcq_bank_rollup ORDER BY university_id,subject,topic,difficulty').all();
test('migration matches worker bootstrap and materializes exact counts, idempotently',()=>{
 assert.equal(migration.split('\n').filter(s=>!s.startsWith('--')).join('\n').trim(),MCQ_ROLLUP_MIGRATION.join(';\n\n')+';');
 const db=fixture(43194);const before=raw(db);
 db.exec(migration);
 assert.deepEqual(rollup(db),before);
 const count=db.prepare('SELECT COUNT(*) AS n, SUM(question_count) AS total FROM mcq_bank_rollup').get();
 assert.equal(count.total,43194);assert.ok(count.n<43194);
 db.exec(migration);assert.deepEqual(rollup(db),before);
 console.log('Synthetic fixture: raw bank rows',count.total,'rollup groups',count.n);
 db.close();
});
test('incremental stats remain exact across insert, conflict update, move, edit, blank explanation and deletion',()=>{
 const db=fixture(30);db.exec(migration);
 const eq=()=>assert.deepEqual(rollup(db),raw(db));
 eq();
 db.prepare('INSERT INTO mcqs VALUES(?,?,?,?,?,?,?)').run('new','uni_1','subject_1','General','hard','', '2026-12-23T12:00:00Z');eq();
 db.prepare('UPDATE mcqs SET explanation=? WHERE id=?').run('Detailed','new');eq();
 db.prepare('UPDATE mcqs SET topic=?, university_id=?, difficulty=?, explanation=? WHERE id=?').run('Mixed','uni_2','easy','','new');eq();
 db.prepare(`INSERT INTO mcqs VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET university_id=excluded.university_id,subject=excluded.subject,topic=excluded.topic,difficulty=excluded.difficulty,explanation=excluded.explanation,created_at=excluded.created_at`).run('new','uni_3','subject_3','Different','medium','Explanation','2026-12-23T13:00:00Z');eq();
 db.prepare('DELETE FROM mcqs WHERE id=?').run('new');eq();
 db.prepare('DELETE FROM mcqs WHERE university_id=?').run('uni_1');eq();
 db.exec('DELETE FROM mcqs');eq();assert.equal(rollup(db).length,0);
 db.close();
});
test('bootstrap does not attempt migration when database quota is exceeded',async()=>{
 let batches=0;
 const db={prepare(){return {first:async()=>{throw new Error("Your account has exceeded D1's daily row read limit")}}},batch:async()=>{batches++}};
 await assert.rejects(()=>ensureMcqRollup(db),/exceeded/);assert.equal(batches,0);
});
test('bootstrap batches one migration, deduplicates concurrent callers and caches successful initialization',async()=>{
 let batches=0,reads=0;
 const db={prepare(sql){return {sql,first:async()=>{reads++;throw new Error('D1_ERROR: no such table: mcq_rollup_state')}}},batch:async stmts=>{batches++;assert.equal(stmts.length,MCQ_ROLLUP_MIGRATION.length)}};
 await Promise.all([ensureMcqRollup(db),ensureMcqRollup(db)]);await ensureMcqRollup(db);assert.equal(batches,1);assert.equal(reads,1);
});
test('critical health and topic endpoints no longer scan raw questions; list counts only scan questions for text searches',()=>{
 const health=worker.slice(worker.indexOf('// GET /api/mcqs/health —'),worker.indexOf('// GET & POST & PATCH /api/mcqs/reports'));
 const list=worker.slice(worker.indexOf('// GET /api/mcqs (live indexed reads'),worker.indexOf('// POST /api/mcqs — Add single MCQ'));
 const topics=worker.slice(worker.indexOf('// GET /api/mcqs/topics —'),worker.indexOf('// GET /api/mcqs/health —'));
 assert.doesNotMatch(health,/FROM mcqs\b/);
 assert.doesNotMatch(topics,/FROM mcqs\b/);
 assert.match(health,/FROM mcq_bank_rollup/);
 assert.match(topics,/SUM\(question_count\)/);
 assert.match(list,/searchParam\s*\? `SELECT COUNT\(\*\) AS cnt FROM mcqs/);
 assert.match(list,/LOWER\(university_id\) IN/);assert.match(list,/SELECT DISTINCT university_id FROM mcq_bank_rollup WHERE LOWER\(university_id\)/);
 assert.doesNotMatch(worker,/INSERT OR REPLACE INTO mcqs/);
});
test('new bank and chapter indices remove the temporary sort and use ordered index scans',()=>{
 const db=fixture(43194);
 const sql='SELECT id FROM mcqs WHERE university_id = ? ORDER BY created_at DESC, id ASC LIMIT 24 OFFSET 0';
 const chapter='SELECT id FROM mcqs WHERE university_id = ? AND subject = ? AND topic = ? ORDER BY created_at DESC,id ASC LIMIT 24';
 const plan=(query,...args)=>db.prepare('EXPLAIN QUERY PLAN '+query).all(...args).map(r=>r.detail).join('; ');
 assert.match(plan(sql,'uni_1'),/TEMP B-TREE/);
 db.exec(readFileSync(new URL('../cloudflare/migrations/0026_mcq_bank_order_index.sql',import.meta.url),'utf8'));
 db.exec(readFileSync(new URL('../cloudflare/migrations/0027_mcq_chapter_order_index.sql',import.meta.url),'utf8'));
 assert.match(plan(sql,'uni_1'),/idx_mcqs_uni_created/);assert.doesNotMatch(plan(sql,'uni_1'),/TEMP B-TREE/);
 assert.match(plan(chapter,'uni_1','subject_1','topic_1'),/idx_mcqs_uni_subject_topic_created_exact/);assert.doesNotMatch(plan(chapter,'uni_1','subject_1','topic_1'),/TEMP B-TREE/);
 db.close();
});

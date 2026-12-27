import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
test('additive usage ledgers leave existing history unchanged and uniquely identify attempts', () => {
 const db=new DatabaseSync(':memory:');
 db.exec("CREATE TABLE daily_starter_usage(uid TEXT, pkt_date TEXT, tests_started INTEGER, PRIMARY KEY(uid,pkt_date)); INSERT INTO daily_starter_usage VALUES('existing','2026-12-26',7)");
 const before=db.prepare('SELECT * FROM daily_starter_usage').all();
 const schema=readFileSync(new URL('../cloudflare/migrations/0028_daily_usage_ledgers.sql',import.meta.url),'utf8');
 db.exec(schema);db.exec(schema);
 assert.deepEqual(db.prepare('SELECT * FROM daily_starter_usage').all(),before);
 for(const [name,when] of [['daily_test_starts','started_at'],['daily_practice_completions','completed_at']]){
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM '+name).get().n,0);
  const sql='INSERT INTO '+name+' (uid,attempt_id,pkt_date,'+when+') VALUES (?,?,?,?)';
  db.prepare(sql).run('synthetic','attempt','2026-12-27',1);
  assert.throws(()=>db.prepare(sql).run('synthetic','attempt','2026-12-28',2),/UNIQUE/);
  db.prepare(sql).run('other','attempt','2026-12-28',2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM '+name).get().n,2);
 }
 db.close();
});

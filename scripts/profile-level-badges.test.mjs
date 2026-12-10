import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleProfileLevel, canonicalProfileLevelAnswer, parseProfileLevelBatch, sendProfileLevelAwardNotice } from '../functions/api/profile-level.ts';
import { profileLevelForCounts, profileLevels } from '../src/lib/profileLevels.ts';

const base = 'https://boardly.cfd';
const url = base + '/api/profile-level';

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE posts(id TEXT, author_uid TEXT, status TEXT, visibility TEXT, is_hidden INTEGER, is_anonymous INTEGER, type TEXT);
    CREATE TABLE universities(id TEXT, is_live INTEGER);
    CREATE TABLE mcqs(id TEXT, university_id TEXT, question TEXT, option_a TEXT, option_b TEXT, option_c TEXT, option_d TEXT, correct_answer TEXT);
    CREATE TABLE questions(id TEXT, status TEXT, needs_review INTEGER, question_text TEXT, options_json TEXT, correct_answer INTEGER);
    INSERT INTO universities VALUES ('live',1), ('hidden',0);
    INSERT INTO posts VALUES ('p1','student_a','published','public',0,0,'notes');
    INSERT INTO posts VALUES ('p2','student_a','published','public',0,1,'notes');
    INSERT INTO posts VALUES ('p3','student_a','published','public',1,0,'notes');
    INSERT INTO posts VALUES ('p4','student_a','published','private',0,0,'notes');
    INSERT INTO posts VALUES ('p5','student_a','published','public',0,0,'repost');
    INSERT INTO posts VALUES ('p6','student_b','published','public',0,0,'notes');
    INSERT INTO posts VALUES ('p7','student_a','draft','public',0,0,'notes');
    INSERT INTO questions VALUES ('shuffled','published',0,'Example 1','["D","C","B","A"]',2);
    INSERT INTO questions VALUES ('review','published',1,'Review','["one","two"]',1);
  `);
  const insert = sqlite.prepare("INSERT INTO mcqs VALUES (?, 'live', ?, 'A', 'B', 'C', 'D', 'B')");
  for (let i = 1; i <= 20; i++) insert.run('q'+i,'Example '+i);
  sqlite.exec("INSERT INTO mcqs VALUES ('unlisted', 'hidden', 'Other', 'A','B','C','D','B')");
  let storageChecks = 0;
  const db = {
    prepare(sql) {
      if (sql.startsWith('CREATE TABLE IF NOT EXISTS profile_level_solves')) storageChecks++;
      const statement = sqlite.prepare(sql);
      const bound = (vals) => ({
        run: async () => { const writes = statement.run(...vals); return { success: true, meta:{ changes:Number(writes.changes) } }; },
        first: async () => statement.get(...vals) || null,
        all: async () => ({ results: statement.all(...vals) }),
      });
      if (sql.includes('?1')) {
        return { bind(...values) { return bound([Object.fromEntries(values.map((v,i)=>[String(i+1),v]))]); } };
      }
      return { ...bound([]), bind: (...vals) => bound(vals) };
    },
    batch: (stmts) => Promise.all(stmts.map((stmt) => stmt.run())),
  };
  const verify = async (header) => header === 'Bearer registered' ? { uid: 'student_a' } :
    header === 'Bearer guest' ? { uid:'guest_123' } :
    header === 'Bearer anonymous' ? { uid:'anon123', signInProvider:'anonymous' } : null;
  const run = (r) => handleProfileLevel(r, { DB: db }, verify);
  return { sqlite, run, db, storageChecks: () => storageChecks };
}

function post(data, token='registered', origin=base, host=base) {
  return new Request(host+'/api/profile-level', {
    method:'POST', headers:{ 'Content-Type':'application/json', Authorization:'Bearer '+token, Origin:origin },
    body: JSON.stringify(data),
  });
}
const bank = 'university';
const twenty = Array.from({length:20}, (_,i)=>({id:'q'+(i+1), picked:'B'}));
test('each award requires both thresholds, including final level', () => {
  for (const l of profileLevels.slice(1)) {
    assert.equal(profileLevelForCounts(l.mcqs, l.posts).level, l.level);
    assert.equal(profileLevelForCounts(l.mcqs-1, l.posts).level, l.level-1);
    assert.equal(profileLevelForCounts(l.mcqs, l.posts-1).level, l.level-1);
  }
});
test('shuffled options use the published answer text and reject ambiguous or wrong choices', () => {
  const row = {correct_answer:2, question_text:'Stem', options_json:'["1","2","4","3"]'};
  assert.ok(canonicalProfileLevelAnswer({id:'x',picked:'4'},row,'practice'));
  assert.equal(canonicalProfileLevelAnswer({id:'x',picked:'3'},row,'practice'),null);
  assert.equal(canonicalProfileLevelAnswer({id:'x',picked:'4'},{...row,options_json:'["1","4","4","3"]'},'practice'),null);
  assert.equal(parseProfileLevelBatch({bank,answers:Array(257).fill({id:'v',picked:'B'})}),null);
});
test('wrong, unlisted or under-review answers never enter the progress ledger', async () => {
  const {run}=fixture();
  const wrong = await run(post({bank,answers:[{id:'q1',picked:'A'},{id:'unlisted',picked:'B'}]}));
  assert.deepEqual(await wrong.json(),{ok:true,level:1,solved:0,posts:1});
  const review = await run(post({bank:'practice',answers:[{id:'review',picked:'two'}]}));
  assert.deepEqual(await review.json(),{ok:true,level:1,solved:0,posts:1});
});
test('real SQLite data earns an automatic badge, dedupes across banks, and excludes hidden posts', async () => {
  const {run,sqlite}=fixture();
  const record = await (await run(post({bank,answers:twenty}))).json();
  assert.deepEqual(record,{ok:true,level:2,solved:20,posts:1});
  assert.deepEqual(await (await run(post({bank:'practice',answers:[{id:'shuffled',picked:'B'}]}))).json(),record);
  assert.deepEqual(await (await run(post({bank,answers:twenty}))).json(),record);
  const publicResult=await run(new Request(url+'?uid=student_a'));
  assert.deepEqual(await publicResult.json(),{ok:true,level:2});
  assert.match(publicResult.headers.get('cache-control'),/no-store/);
  sqlite.exec("UPDATE posts SET is_hidden=1 WHERE id='p1'");
  assert.deepEqual(await (await run(new Request(url+'?uid=student_a'))).json(),{ok:true,level:1});
});
test('rejects guest, anonymous, unverified and cross-origin writes', async () => {
  const {run}=fixture();
  const data={bank,answers:twenty};
  assert.equal((await run(new Request(url))).status,401);
  assert.equal((await run(post(data,'guest'))).status,401);
  assert.equal((await run(post(data,'anonymous'))).status,401);
  assert.equal((await run(post(data,'unknown'))).status,401);
  assert.equal((await run(post(data,'registered','https://example.org'))).status,403);
});
test('preview and production award records are independent', async () => {
  const {run}=fixture();
  const preview='https://a123.scholario.pages.dev';
  assert.equal((await (await run(post({bank,answers:twenty},'registered',preview,preview))).json()).level,2);
  assert.deepEqual(await (await run(new Request(url+'?uid=student_a'))).json(),{ok:true,level:1});
});

test('award email uses a stable key and is only sent once per attained level', async () => {
  const {db}=fixture();
  const delivered=[];
  const send=async (_env, message) => { delivered.push(message); return 'queued'; };
  await sendProfileLevelAwardNotice(db, {}, 'student_a', 'test@example.test', 1, send);
  await sendProfileLevelAwardNotice(db, {}, 'student_a', 'test@example.test', 3, send,1000000);
  await sendProfileLevelAwardNotice(db, {}, 'student_a', 'test@example.test', 3, send,2000000);
  await sendProfileLevelAwardNotice(db, {}, 'student_a', 'test@example.test', 2, send,2000000);
  await sendProfileLevelAwardNotice(db, {}, 'student_a', 'test@example.test', 4, send,2000000);
  assert.equal(delivered.length,2);
  assert.match(delivered[0].subject,/Learner/);
  assert.match(delivered[1].subject,/Contributor/);
  assert.match(delivered[1].key,/^profile-level-4-[a-f0-9]{64}$/);
});

test('first badge read initializes storage; warm public and signed-in reads skip the extra database call', async () => {
  const {run, storageChecks} = fixture();
  const own = () => new Request(url, { headers: { Authorization: 'Bearer registered' } });
  assert.deepEqual(await (await run(own())).json(), {ok:true, level:1, solved:0, posts:1});
  assert.equal(storageChecks(), 1);
  assert.deepEqual(await (await run(own())).json(), {ok:true, level:1, solved:0, posts:1});
  assert.deepEqual(await (await run(new Request(url + '?uid=student_a'))).json(), {ok:true, level:1});
  assert.equal(storageChecks(), 1);
});

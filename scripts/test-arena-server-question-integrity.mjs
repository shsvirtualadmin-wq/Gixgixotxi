import assert from 'node:assert/strict';
import fs from 'node:fs';

const worker = fs.readFileSync('cloudflare/worker.js', 'utf8');
const session = fs.readFileSync('cloudflare/arenaSession.js', 'utf8');
const runner = fs.readFileSync('src/pages/GrandLineTestRunnerPage.tsx', 'utf8');
const service = fs.readFileSync('src/services/ambassadorTestService.ts', 'utf8');

// The Worker exposes a protected progress endpoint and persists only server-accepted answers.
assert.ok(worker.includes("const progressMatch = path.match(/^\\/api\\/tests\\/([^/]+)\\/progress$/);"), "Progress route must match the test-specific endpoint");
assert.match(worker, /action === 'answer'/);
assert.match(worker, /action === 'advance'/);
assert.match(worker, /currentTestStatus !== 'live'/, 'Ended or force-closed tests must reject new answers');
assert.match(worker, /TEST_ALREADY_IN_PROGRESS/, 'Test questions must not be editable after an attempt starts');
assert.match(worker, /ALREADY_ATTEMPTED.*409|This attempt has already been submitted/, 'Submitted attempts must reject later answer writes');
assert.match(worker, /arenaSaveQuestionAnswer\(db, testId, user\.uid/);
assert.match(worker, /const rawAnswers = progress\.answers \|\| \{\}/, 'Final scoring must use persisted answers, not the client answer payload');

// The server rejects writes unless the requested question is current and its deadline has not passed.
assert.match(session, /current_position=\?4/);
assert.match(session, /question_deadline_at>\?6/);
assert.match(session, /arena_question_answers\.locked=0/);
assert.match(session, /SET locked=1/);
assert.match(session, /status=\?4/);
assert.match(session, /Number\(progress.currentPosition\) \+ 1 >= questionCount \? 'completed' : 'active'/);
assert.match(session, /Allow delayed finalization after/);

// The UI sends answers and progression to the server and restores the server progress after reload.
assert.match(service, /export async function getArenaQuestionProgress/);
assert.match(service, /export async function saveArenaQuestionAnswer/);
assert.match(service, /export async function advanceArenaQuestion/);
assert.match(runner, /getArenaQuestionProgress\(res\.id\)/);
assert.match(runner, /saveArenaQuestionAnswer\(test\.id, currentIndex, currentQ\.id, idx\)/);
assert.match(runner, /advanceArenaQuestion\(test\.id, currentIndex\)/);
assert.match(runner, /getArenaQuestionProgress\(test\.id\)/);

console.log('Arena server question-integrity checks passed.');

// Exercise the production SQL against an isolated SQLite database through the D1 API
// shape. Parameterized status assignments are verified by persisted values.
const { DatabaseSync } = await import('node:sqlite');
const {
  arenaStart,
  arenaEnsureQuestionProgress,
  arenaReadQuestionProgress,
  arenaSaveQuestionAnswer,
  arenaAdvanceQuestion,
  arenaSyncQuestionProgress,
  arenaSubmission,
} = await import('../cloudflare/arenaSession.js');

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(`CREATE TABLE test_questions(test_id TEXT, id TEXT, position INTEGER);
INSERT INTO test_questions VALUES ('sample','first',0), ('sample','second',1);`);
let raceBeforeBatch;
let failBatch = false;
function prepared(sql, values = []) {
  const stmt = sqlite.prepare(sql);
  // D1's numbered placeholders map to SQLite's named bindings.
  const params = Object.fromEntries(values.map((value, index) => [`?${index + 1}`,value]));
  const invoke = (method) => Reflect.apply(stmt[method], stmt, values.length ? [params] : []);
  return {
    bind: (...next) => prepared(sql, next),
    first: async () => invoke('get') ?? null,
    all: async () => ({ success: true, results: invoke('all') }),
    run: async () => ({ success: true, meta: { changes: Number(invoke('run').changes) } }),
  };
}
const db = {
  prepare: prepared,
  async batch(statements) {
    if (raceBeforeBatch) { const race = raceBeforeBatch; raceBeforeBatch = null; await race(); }
    if (failBatch) { failBatch = false; return [{success:false}, {success:false}]; }
    sqlite.exec('BEGIN');
    try {
      const results = [];
      for (const stmt of statements) results.push(await stmt.run());
      sqlite.exec('COMMIT');
      return results;
    } catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  },
};
const test = { id:'sample', visibility:'public', status:'published', startAt:1000, endAt:121000, durationMinutes:2 };
const uid = 'isolated-student';
const att = await arenaStart(db,test,uid,1000);
assert.deepEqual({...att}, {startedAt:1000,deadlineAt:121000});
const reopened = await arenaStart(db,test,uid,2000);
assert.deepEqual({...reopened}, {...att}, 'Retry must not reset the session clock');
let current = await arenaEnsureQuestionProgress(db,test,uid,att,2,1000);
assert.equal(current.status,'active'); assert.equal(current.currentPosition,0);
assert.equal(await arenaSaveQuestionAnswer(db,test.id,uid,'first',0,1,2000),true);
assert.equal(await arenaSaveQuestionAnswer(db,test.id,uid,'second',1,2,2000),false, 'Future position cannot be answered');
assert.equal(await arenaSaveQuestionAnswer(db,test.id,uid,'first',0,3,61000),false, 'Deadline is exclusive');
raceBeforeBatch = async () => { assert.equal(await arenaAdvanceQuestion(db,test,uid,att,2,0,3000),true); };
assert.equal(await arenaAdvanceQuestion(db,test,uid,att,2,0,3001),false,'Concurrent stale advance must not report success');
current = await arenaReadQuestionProgress(db,test.id,uid);
assert.equal(current.currentPosition,1);
assert.equal(current.status,'active');
assert.deepEqual(current.answers,{0:1});
assert.equal(await arenaSaveQuestionAnswer(db,test.id,uid,'first',0,0,4000),false,'Locked answer cannot be overwritten');
assert.equal(await arenaSaveQuestionAnswer(db,test.id,uid,'second',1,2,4000),true);
failBatch=true;
await assert.rejects(arenaAdvanceQuestion(db,test,uid,att,2,1,5000),/could not be saved/);
assert.equal((await arenaReadQuestionProgress(db,test.id,uid)).status,'active','A failed advance cannot fake completion');
assert.equal(await arenaAdvanceQuestion(db,test,uid,att,2,1,5001),true);
current=await arenaReadQuestionProgress(db,test.id,uid);
assert.equal(current.currentPosition,2);
assert.equal(current.status,'completed','Final question completes via bound status');
assert.deepEqual(current.answers,{0:1,1:2});
assert.equal(await arenaSaveQuestionAnswer(db,test.id,uid,'second',1,0,5002),false);
assert.equal(await arenaAdvanceQuestion(db,test,uid,att,2,1,5002),false);
assert.equal(arenaSubmission(test,att,122000).ok,true,'Natural cutoff permits finalization from saved answers only');
assert.equal(arenaSubmission({...test,statusMode:'forceEnded'},att,122000).ok,false);
const uid2='other-isolated-student';
const att2=await arenaStart(db,test,uid2,1000);
await arenaEnsureQuestionProgress(db,test,uid2,att2,2,1000);
assert.deepEqual((await arenaReadQuestionProgress(db,test.id,uid2)).answers,{},'Other students cannot see answers');
assert.equal((await arenaSyncQuestionProgress(db,test,uid2,att2,2,121000)).status,'completed');
sqlite.close();
console.log('Arena actual SQLite persistence, deadline, stale advance and isolation checks passed.');

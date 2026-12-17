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
assert.match(session, /status='completed'/);
assert.match(session, /Allow delayed finalization of server-locked answers/);

// The UI sends answers and progression to the server and restores the server progress after reload.
assert.match(service, /export async function getArenaQuestionProgress/);
assert.match(service, /export async function saveArenaQuestionAnswer/);
assert.match(service, /export async function advanceArenaQuestion/);
assert.match(runner, /getArenaQuestionProgress\(res\.id\)/);
assert.match(runner, /saveArenaQuestionAnswer\(test\.id, currentIndex, currentQ\.id, idx\)/);
assert.match(runner, /advanceArenaQuestion\(test\.id, currentIndex\)/);
assert.match(runner, /getArenaQuestionProgress\(test\.id\)/);

console.log('Arena server question-integrity checks passed.');

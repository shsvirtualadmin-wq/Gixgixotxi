import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(process.cwd());
const runner = fs.readFileSync(path.join(rootDir, 'src/pages/GrandLineTestRunnerPage.tsx'), 'utf8');
const service = fs.readFileSync(path.join(rootDir, 'src/services/ambassadorTestService.ts'), 'utf8');

// Arena remains a single-question-at-a-time exam. The server alone owns progression.
assert.match(runner, /questionDeadlineRef\.current = Date\.now\(\) \+ Math\.max\(0, questionDeadlineAt - getServerNowMs\(\)\)/);
assert.match(runner, /Question time left:/, 'The active question countdown must be visible');
assert.match(runner, /remaining > 0 \|\| syncingProgressRef\.current \|\| Date\.now\(\) < progressRetryAfterRef\.current/, 'Expired question synchronization is single-flight and respects retry delay');
assert.match(runner, /getArenaQuestionProgress\(test\.id\)[\s\S]*setCurrentIndex\(Math\.max\(0, Math\.min\(test\.questions\.length, Number\(progress\.currentPosition \|\| 0\)\)\)\)/, 'Timeout must use the next authoritative server position');
assert.match(runner, /advanceArenaQuestion\(test\.id, currentIndex\)[\s\S]*progress\.currentPosition/, 'Manual Next also uses authoritative progression');
assert.match(runner, /progress\.status === 'completed' \|\| progress\.status === 'expired'/);
assert.doesNotMatch(runner, /setCurrentIndex\(\(index\) => Math\.min/, 'No local next-question fallback');
assert.doesNotMatch(runner, /Previous<\/button>/, 'Progressive exams must not allow returning to an earlier question');

// Leaving the active tab or closing the page requests submission; keepalive lets the request continue during unload.
assert.match(runner, /document\.addEventListener\('visibilitychange', submitWhenHidden\)/);
assert.match(runner, /window\.addEventListener\('pagehide', submitOnPageHide\)/);
assert.match(runner, /window\.addEventListener\('popstate', submitOnPageHide\)/, 'Browser back navigation must submit the active attempt');
assert.match(runner, /finishRef\.current\(true\)/, 'Exit submissions must use the keepalive path');
assert.match(runner, /onClick=\{\(\) => \{ void handleFinish\(\); \}\}/, 'The in-app Exit action must submit rather than discard answers');
assert.match(service, /keepalive: Boolean\(params\.keepalive\)/, 'The submit API must forward fetch keepalive');
assert.match(service, /timeoutMs: params\.keepalive \? 60000 : 15000/, 'Unload submissions must not be aborted by the normal short request timeout');

console.log('grandLineProgressiveExam tests passed!');

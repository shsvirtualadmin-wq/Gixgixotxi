import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(process.cwd());
const runner = fs.readFileSync(path.join(rootDir, 'src/pages/GrandLineTestRunnerPage.tsx'), 'utf8');
const service = fs.readFileSync(path.join(rootDir, 'src/services/ambassadorTestService.ts'), 'utf8');

// Arena remains a single-question-at-a-time experience with a fixed per-question slice.
assert.match(runner, /const perQuestionSeconds = Math\.max\(1, Math\.floor\(\(\(test\.durationMinutes \|\| 20\) \* 60\) \/ Math\.max\(1, test\.questions\.length\)\)\)/);
assert.match(runner, /Question time left:/, 'The active question countdown must be visible');
assert.match(runner, /expiredQuestionRef\.current = currentIndex/, 'Each question timeout must be handled once');
assert.match(runner, /setCurrentIndex\(\(index\) => Math\.min\(test\.questions\.length - 1, index \+ 1\)\)/, 'Question timeout must advance to the next question');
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

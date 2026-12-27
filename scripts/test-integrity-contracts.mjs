import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { r2ResponseBody } from '../functions/_utils/r2ResponseBody.ts';
import { canUseCustomMedia } from '../src/lib/userMedia.ts';

test('R2 response adapts streamed bytes without buffering or losing cancellation', async () => {
  const bytes = new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.of(0, 1, 2));
      controller.enqueue(Uint8Array.of(3, 4));
      controller.close();
    }
  });
  const response = new Response(r2ResponseBody(bytes));
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), Uint8Array.of(0, 1, 2, 3, 4));
  assert.equal(bytes.locked, false);
  let cancelled;
  const pending = new ReadableStream({ cancel(reason) { cancelled = reason; } });
  const adapted = r2ResponseBody(pending);
  await adapted.cancel('fixture finished');
  assert.equal(cancelled, 'fixture finished');
  assert.equal(pending.locked, false);
});

test('media entitlement uses caller reference clock, never an expired future comparison', () => {
  const expires = Date.parse('2001-01-02T00:00:00.000Z');
  const account = {
    uid: 'isolated-user',
    plan: 'pro',
    isPro: true,
    proUntil: new Date(expires).toISOString(),
    planExpiresAt: new Date(expires).toISOString(),
  };
  assert.equal(canUseCustomMedia(account, { nowMs: expires - 1 }), true);
  assert.equal(canUseCustomMedia(account, { nowMs: expires + 1 }), false);
});

test('role recovery checks only protected server fields and cannot mint based on editable captainStatus', () => {
  const gate = fs.readFileSync('functions/_utils/adminRoleGate.ts','utf8');
  const fallback = gate.slice(gate.indexOf('// 2. Fallback check against server-side Firestore'), gate.indexOf('  if (!captainSource) {\n    return'));
  assert.match(fallback,/new FirestoreRestAdapter\(sa, projectId, databaseId\)/);
  assert.match(fallback,/await fsAdapter.getDoc\(/);
  assert.match(fallback,/userDoc.isCaptain === true/);
  assert.doesNotMatch(fallback,/captainStatus/);
  assert.match(gate,/claimMintError: captainMintError/);
});

test('React click submits explicitly rather than misinterpreting click event as network keepalive', () => {
  const runner = fs.readFileSync('src/pages/GrandLineTestRunnerPage.tsx','utf8');
  assert.doesNotMatch(runner,/onClick=\{handleFinish\}/);
  assert.equal(runner.match(/onClick=\{\(\) => void handleFinish\(\)\}/g)?.length,2);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { issueIntelligenceAssetCookie } from '../../functions/_utils/intelligenceAssetGrant';
import { onRequest } from '../../functions/intelligence-private/[[path]]';

const origin = 'https://boardly.cfd';
const path = '/intelligence-private/IntelligenceLab-fixture.js';
const privateTestKey = 'synthetic-test-only-signing-key';
const env = { BOARDLY_INTELLIGENCE_ASSET_SECRET: privateTestKey };
const next = async () => new Response('export {};', { headers: { 'Content-Type': 'application/javascript' } });

test('private chunks require a deployment-bound, same-origin grant', async () => {
  const grant = await issueIntelligenceAssetCookie(new Request(origin + '/api/admin/intelligence'), privateTestKey);
  assert.match(grant, /HttpOnly; Secure; SameSite=Strict/);
  assert.match(grant, /Path=\/intelligence-private\//);
  const cookie = grant.split(';')[0];
  assert.equal((await onRequest({ request: new Request(origin + path), env, next })).status, 403);
  assert.equal((await onRequest({ request: new Request('https://preview.scholario.pages.dev' + path, { headers: { Cookie: cookie } }), env, next })).status, 403);
  assert.equal((await onRequest({ request: new Request(origin + path, { headers: { Cookie: cookie, 'Sec-Fetch-Site': 'cross-site' } }), env, next })).status, 403);
  const response = await onRequest({ request: new Request(origin + path, { headers: { Cookie: cookie } }), env, next });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(await response.text(), 'export {};');
  assert.equal((await onRequest({ request: new Request(origin + path, { headers: { Cookie: cookie } }), env, next: async () => new Response('<html>Fallback</html>') })).status, 404);
});

test('asset handler neither accepts writes nor serves other files', async () => {
  const blocked = async () => { throw new Error('asset origin should not be read'); };
  assert.equal((await onRequest({ request: new Request(origin + path, { method: 'POST' }), env, next: blocked })).status, 405);
  assert.equal((await onRequest({ request: new Request(origin + '/intelligence-private/version.json'), env, next: blocked })).status, 404);
});

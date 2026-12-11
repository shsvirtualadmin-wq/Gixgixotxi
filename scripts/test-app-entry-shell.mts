import assert from 'node:assert/strict';
import test from 'node:test';
import { appEntryShell, isAppEntryPath } from '../functions/_utils/appEntryShell.ts';

const origin = 'https://boardly.cfd';

test('known app routes keep their path, query and credentials out of the asset fetch', async () => {
  for (const path of ['/dashboard', '/settings', '/practice?subject=physics&chapter=vectors',
    '/profile', '/results', '/notifications', '/bookmarks', '/wallet', '/checkout',
    '/settings/privacy', '/dashboard/formulas/a-formula', '/test/t1/result',
    '/grand-line/test/t1/run', '/commons/new']) {
    const outer = new Request(origin + path, { headers: { Cookie: 'private=1', Authorization: 'Bearer test' } });
    const response = await appEntryShell(outer, {
      async fetch(value) {
        const request = value as Request;
        assert.equal(request.url, origin + '/');
        assert.equal(request.headers.has('Cookie'), false);
        assert.equal(request.headers.has('Authorization'), false);
        return new Response('<main>shell</main>', { headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'x=1' } });
      },
    });
    assert.equal(response?.status, 200, path);
    assert.equal(response?.headers.get('Location'), null, path);
    assert.equal(response?.headers.get('Set-Cookie'), null, path);
    assert.match(response!.headers.get('X-Robots-Tag')!, /noindex/);
    assert.match(response!.headers.get('Cache-Control')!, /no-store/);
    assert.equal(await response?.text(), '<main>shell</main>');
    assert.equal(outer.url, origin + path);
  }
});

test('HEAD is bodyless and non-app routes are not intercepted', async () => {
  let calls = 0;
  const assets = { async fetch() {
    calls++;
    return new Response('<main>shell</main>', { headers: { 'Content-Type': 'text/html' } });
  } };
  const head = await appEntryShell(new Request(origin + '/dashboard', { method: 'HEAD' }), assets);
  assert.equal(head?.status, 200);
  assert.equal(await head?.text(), '');
  for (const path of ['/', '/arena', '/login', '/mcqs/physics', '/material/a-note',
    '/profile/public-handle', '/u/public-handle', '/formulas/a-formula', '/grand-line/test/t1',
    '/dashboard/fake.js', '/dashboard/escaped%2fsubpath']) {
    assert.equal(isAppEntryPath(path), false, path);
    assert.equal(await appEntryShell(new Request(origin + path), assets), null, path);
  }
  assert.equal(await appEntryShell(new Request(origin + '/dashboard', { method: 'POST' }), assets), null);
  assert.equal(calls, 1);
});

test('bad asset responses fall through instead of passing a homepage redirect to the caller', async () => {
  for (const response of [new Response(null, { status: 308, headers: { Location: '/' } }),
    new Response('not HTML'), new Response(null, { status: 404 })]) {
    assert.equal(await appEntryShell(new Request(origin + '/dashboard'), {
      fetch: async () => response,
    }), null);
  }
});

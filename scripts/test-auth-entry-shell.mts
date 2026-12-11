import assert from 'node:assert/strict';
import test from 'node:test';
import { authEntryShell } from '../functions/_utils/authEntryShell.ts';

test('direct auth links serve the SPA in place without passing account details to assets', async () => {
  for (const path of ['/login?next=%2Fdashboard%2Fpractice', '/signup', '/forgot-password',
    '/verify-email?mode=verifyEmail&oobCode=test-code']) {
    const request = new Request('https://boardly.cfd' + path, {
      headers: { Cookie: 'test=fixture', 'If-None-Match': 'fixture', Authorization: 'Bearer fixture' },
    });
    const response = await authEntryShell(request, {
      async fetch(input) {
        assert.ok(input instanceof Request);
        assert.equal(input.url, 'https://boardly.cfd/');
        assert.equal(input.method, 'GET');
        assert.equal(input.redirect, 'manual');
        assert.deepEqual([...input.headers], [['accept', 'text/html']]);
        return new Response('<div id="root"></div>', {
          headers: { 'Content-Type': 'text/html', 'X-Content-Type-Options': 'nosniff' },
        });
      },
    });
    assert.equal(response?.status, 200);
    assert.equal(response.headers.get('Location'), null);
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    assert.match(response.headers.get('Cache-Control')!, /no-store/);
    assert.equal(await response.text(), '<div id="root"></div>');
    assert.equal(new URL(request.url).pathname + new URL(request.url).search, path);
  }
});

test('HEAD returns the auth shell headers without a response body', async () => {
  const response = await authEntryShell(new Request('https://boardly.cfd/login', { method: 'HEAD' }), {
    async fetch(input) {
      assert.ok(input instanceof Request);
      assert.equal(input.method, 'HEAD');
      return new Response(null, { headers: { 'Content-Type': 'text/html' } });
    },
  });
  assert.equal(response?.status, 200);
  assert.equal(response.body, null);
});

test('unrelated paths, POST actions and unexpected asset responses retain their existing routing', async () => {
  const neverFetch = {
    async fetch() {
      assert.fail('must not fetch');
    },
  };
  for (const path of ['/login/help', '/assets/entry.js', '/dashboard', '/api/auth/me']) {
    assert.equal(await authEntryShell(new Request('https://boardly.cfd' + path), neverFetch), null);
  }
  assert.equal(await authEntryShell(new Request('https://boardly.cfd/login', { method: 'POST' }), neverFetch), null);
  const request = new Request('https://boardly.cfd/login');
  assert.equal(await authEntryShell(request), null);
  for (const response of [Response.redirect('https://boardly.cfd/', 308), new Response('not html'),
    new Response(null, { status: 503, headers: { 'Content-Type': 'text/html' } })]) {
    assert.equal(await authEntryShell(request, { fetch: async () => response }), null);
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { appRoutePatterns } from './app-route-manifest.mjs';
import { routeRequest } from '../functions/_utils/routeRequest.ts';
import { onRequest as pageRequest } from '../functions/[[path]].ts';
import { onRequest as middleware } from '../functions/_middleware.ts';

const origin = 'https://boardly.cfd';
const manifest = JSON.parse(fs.readFileSync('dist/_route-manifest.json', 'utf8'));
const assets = {
  async fetch(input: RequestInfo | URL) {
    const request = input instanceof Request ? input : new Request(input);
    const url = new URL(request.url);
    assert.equal(url.search, '', 'asset binding must not receive navigation query');
    assert.equal(request.headers.has('Cookie'), false);
    assert.equal(request.headers.has('Authorization'), false);
    // Model Pages' /index.html pretty-URL redirect, not just a generic file server.
    if (url.pathname === '/index.html') return Response.redirect(origin + '/', 301);
    const path = url.pathname === '/' ? '/index.html' : url.pathname.replace(/\/$/, '');
    const candidates = [`dist${path}`, `dist${path}.html`];
    const file = candidates.find(f => fs.existsSync(f) && fs.statSync(f).isFile());
    if (!file) return new Response(request.method === 'HEAD' ? null : fs.readFileSync('dist/404.html'), { status: 404, headers: { 'Content-Type': 'text/html' } });
    return new Response(request.method === 'HEAD' ? null : fs.readFileSync(file), { headers: {
      'Content-Type': file.endsWith('.json') ? 'application/json' : file.endsWith('.xml') ? 'application/xml' : 'text/html',
    } });
  },
};

function request(path: string, method = 'GET', ua = 'Mozilla/5.0') {
  const req = new Request(origin + path, { method, headers: { 'User-Agent': ua } });
  const context = { request: req, env: { ASSETS: assets }, waitUntil() {}, next: () => assets.fetch(req) };
  return middleware({ ...context, next: () => pageRequest(context as any) });
}

test('unknown routes are real, canonical-free noindex 404s for readers and crawlers', async () => {
  for (const path of ['/thispagedoesnotexist123', '/unknown/nested?x=1', '/dashboard/not-a-real-screen',
    '/admin/not-a-real-screen', '/guides/not-a-real-guide', '/missing.json', '/missing.html', '/mcqs/no-such-subject', '/mcqs/physics/no-such-chapter']) {
    for (const ua of ['Mozilla/5.0', 'Googlebot', 'WhatsApp/2.26']) {
      const response = await request(path, 'GET', ua);
      assert.equal(response.status, 404, `${path} ${ua}`);
      const html = await response.text();
      assert.match(html, /Page not found|Not Found/);
      if (!path.includes('.')) {
        assert.match(html, /noindex/);
        assert.doesNotMatch(html, /rel=["']canonical/i);
        for (const link of ['/mcqs', '/material', '/formulas']) assert.ok(html.includes(`href="${link}"`));
      }
    }
    const head = await request(path, 'HEAD');
    assert.equal(head.status, 404);
    assert.equal(await head.text(), '');
  }
});

test('all declared non-error React routes survive direct entry and HEAD without broad app prefixes', async () => {
  const patterns = appRoutePatterns(fs.readFileSync('src/App.tsx', 'utf8'));
  assert.ok(patterns.includes('/dashboard/practice/study'));
  assert.ok(patterns.includes('/superadmin/questions'));
  assert.ok(!patterns.includes('/dashboard/*'));
  assert.ok(!patterns.includes('*'));
  for (const path of patterns.filter((p: string) => !p.includes('*')).map((p: string) => p.replace(/:subject(?:Id)?/g, 'physics').replace(/:chapter/g, 'vectors-equilibrium').replace(/:university/g, 'mdcat').replace(/:[^/]+/g, 'fixture-id'))) {
    const response = await request(path);
    assert.equal(response.status, 200, path);
    const head = await request(path, 'HEAD');
    assert.equal(head.status, 200, path);
    assert.equal(await head.text(), '', path);
  }
});

test('every URL in captured live sitemaps remains HTTP 200 through middleware and page function', { skip: !process.env.LIVE_SITEMAP_URLS }, async () => {
  const fixturePath = process.env.LIVE_SITEMAP_URLS;
  assert.ok(fixturePath, 'Set LIVE_SITEMAP_URLS to the combined captured live sitemap URL JSON');
  const urls: string[] = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  assert.ok(urls.length >= 829);
  for (const url of urls) {
    const path = new URL(url).pathname;
    const response = await request(path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.doesNotMatch(html, /<title>Page not found/);
  }
  console.log(`Live sitemap regression: ${urls.length}/${urls.length} HTTP 200`);
});

test('every generated sitemap URL remains routable', async () => {
  const urls = fs.readFileSync('dist/sitemap.xml', 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g);
  let count = 0;
  for (const [, url] of urls) {
    assert.equal((await request(new URL(url).pathname)).status, 200, url);
    count++;
  }
  assert.ok(count > 100);
});

test('prerendered public pages retain distinct titles and canonical URLs', async () => {
  for (const path of ['/pricing', '/guides/mdcat-preparation', '/mcqs/physics/vectors-equilibrium']) {
    const response = await request(path);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.ok(html.includes(`href="${origin}${path}"`), path);
    assert.doesNotMatch(html, /<title>Page not found/);
  }
  assert.ok(manifest.pages.includes('/guides/mdcat-preparation'));
});

test('API/static/non-navigation paths bypass route manifest and missing manifest fails safely', async () => {
  for (const path of ['/api/questions', '/robots.txt', '/sitemap.xml', '/assets/test.js']) {
    assert.equal(await routeRequest({ request: new Request(origin + path), env: {}, next: async () => new Response() }), null);
  }
  const response = await routeRequest({ request: new Request(origin + '/pricing'), env: {}, next: async () => new Response() });
  assert.equal(response?.status, 503);
});

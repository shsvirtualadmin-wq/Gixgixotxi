import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { retiredPublicRouteResponse } from '../functions/_utils/retiredPublicRoutes.ts';

const request = (path: string, method = 'GET') => new Request('https://boardly.cfd' + path, { method });

test('retired URLs return a useful HTTP 404 even with a trailing slash or query', async () => {
  for (const path of ['/app', '/fsc-matric/', '/mcqs/biology/human-physiology?src=old',
    '/mcqs/physics/waves-and-oscillations']) {
    const page = retiredPublicRouteResponse(request(path));
    assert.equal(page?.status, 404);
    assert.equal(page?.headers.get('x-robots-tag'), 'noindex, follow');
    assert.match(await page!.text(), /<h1>Page not found<\/h1>/);
    const head = retiredPublicRouteResponse(request(path, 'HEAD'));
    assert.equal(head?.status, 404);
    assert.equal(await head?.text(), '');
  }
});

test('current public lessons, private paths and other request methods are untouched', () => {
  for (const path of ['/mcqs/mdcat', '/mcqs/physics/oscillations-simple-harmonic-motion',
    '/dashboard/practice', '/login', '/api/health', '/formulas', '/app/other']) {
    assert.equal(retiredPublicRouteResponse(request(path)), null, path);
  }
  assert.equal(retiredPublicRouteResponse(request('/app', 'POST')), null);
});

test('known replacement URLs redirect and sitemap excludes noncanonical material details', () => {
  const redirects = readFileSync('public/_redirects', 'utf8');
  assert.match(redirects, /^\/mdcat \/mcqs\/mdcat 301$/m);
  assert.match(redirects, /^\/store\/get-kobans \/kobans 301$/m);
  const worker = readFileSync('cloudflare/worker.ts', 'utf8');
  const sitemap = worker.slice(worker.indexOf('// 1. Dynamic Sitemap'), worker.indexOf('// 2. Server-Rendered SEO'));
  assert.match(sitemap, /urls\.add\(`https:\/\/boardly\.cfd\/commons\/post\//);
  assert.doesNotMatch(sitemap, /\/material\//);
});

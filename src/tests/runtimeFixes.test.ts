import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import worker from '../../cloudflare/worker';
import { resolveEffectivePlan } from '../hooks/useEffectivePlan';
import { onRequest as pagesOnRequest } from '../../functions/[[path]]';

test('cloudflare worker returns 404 (not index.html) for missing static CSS/JS assets and never caches index.html', async () => {
  const mockAssets = {
    async fetch(req: Request) {
      const url = new URL(req.url);
      if (url.pathname === '/index.html') {
        return new Response('<!doctype html><html><body>SPA</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      return new Response('<!doctype html><html><body>SPA Fallback</body></html>', {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    },
  };

  const cssRes = await worker.fetch(
    new Request('https://boardly.cfd/assets/index-deadbeef.css'),
    { ASSETS: mockAssets } as any,
    {} as any
  );
  assert.equal(cssRes.status, 404);
  assert.match(cssRes.headers.get('cache-control') || '', /no-store/);

  const jsRes = await worker.fetch(
    new Request('https://boardly.cfd/assets/chunk-deadbeef.js'),
    { ASSETS: mockAssets } as any,
    {} as any
  );
  assert.equal(jsRes.status, 404);

  const htmlRes = await worker.fetch(
    new Request('https://boardly.cfd/settings/account'),
    { ASSETS: mockAssets } as any,
    {} as any
  );
  assert.equal(htmlRes.status, 200);
  const cc = htmlRes.headers.get('cache-control') || '';
  assert.match(cc, /no-store/);
  assert.match(cc, /no-cache/);
  assert.match(cc, /must-revalidate/);
});

test('Pages Function returns 404 when static asset falls back to HTML and enforces no-store on HTML', async () => {
  const missingCssRes = await pagesOnRequest({
    request: new Request('https://boardly.cfd/missing-bundle.css'),
    env: {} as any,
    waitUntil: () => {},
    next: async () =>
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
  });
  assert.equal(missingCssRes.status, 404);

  const rootHtmlRes = await pagesOnRequest({
    request: new Request('https://boardly.cfd/'),
    env: {} as any,
    waitUntil: () => {},
    next: async () =>
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
  });
  assert.equal(rootHtmlRes.status, 200);
  const cc = rootHtmlRes.headers.get('cache-control') || '';
  assert.match(cc, /no-store/);
  assert.match(cc, /no-cache/);
  assert.match(cc, /must-revalidate/);
});

test('resolveEffectivePlan resolves Max plan cleanly once live profile loads', () => {
  const futureDate = new Date(Date.now() + 30 * 86_400_000).toISOString();
  const res = resolveEffectivePlan({
    uid: 'user_max_1',
    plan: 'max_monthly',
    planTier: 'max',
    isMax: true,
    isPremium: true,
    maxUntil: futureDate,
    planExpiresAt: futureDate,
  });
  assert.equal(res.planTier, 'max');
  assert.equal(res.isMax, true);
  assert.equal(res.isPaid, true);
});

test('ProfileView does not seed followersCount from stale user doc counts and shares canonical query', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/profile/ProfileView.tsx'),
    'utf-8'
  );
  assert.doesNotMatch(src, /setFollowersCount\(toSafeCount\(immediateSeed\.followersCount\)\)/);
  assert.doesNotMatch(src, /setFollowersCount\(toSafeCount\(enriched\.followersCount\)\)/);
  assert.match(src, /authStatus === 'loading'/);
  assert.match(src, /getCachedCanonicalFollowList\(/);
});

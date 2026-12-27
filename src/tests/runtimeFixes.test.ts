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
  assert.match(src, /readMemberPage\(uid, direction, \{ offset: 0 \}, controller\.signal\)/);
  assert.match(src, /controller\.signal\.aborted \|\| followsReqIdRef\.current !== reqId/);
  assert.match(src, /applyFollowEvidence\(direction, page\)/);
});

test('index.html enforces pre-paint default light theme, font preloads with fallback metrics, Rocket Loader opt-out, without a splash', () => {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
  assert.match(html, /<html[^>]*class="light"[^>]*data-theme="light"[^>]*background-color:var\(--bg,#f8f9fa\)/i);
  assert.match(html, /<body[^>]*background-color:var\(--bg,#f8f9fa\)/i);
  assert.match(html, /<script data-cfasync="false">/);
  assert.match(html, /<script data-cfasync="false" type="module" src="\/src\/main\.tsx"><\/script>/);
  assert.match(html, /rel="preload"[^>]*Oblata-Display-Regular\.otf/);
  assert.match(html, /rel="preload"[^>]*as="style"[^>]*fonts\.googleapis\.com/);
  assert.match(html, /display=swap/);
  assert.match(html, /font-family:\s*'Space Grotesk Fallback'[\s\S]*?size-adjust:/);
  assert.doesNotMatch(html, /b-app-boot-splash/);
  assert.doesNotMatch(html, /b-boot-spinner/);
});

test('Routes start without splash gates and use accessible route fallback', () => {
  const appSrc = fs.readFileSync('src/App.tsx', 'utf-8');
  assert.doesNotMatch(appSrc, /AppBootSplash|hasMainStylesheetToken|isAppReady/);
  assert.match(fs.readFileSync('src/main.tsx', 'utf-8'), /v7_startTransition: false/);
  assert.doesNotMatch(fs.readFileSync('src/components/ui/BoardlyLoader.tsx', 'utf-8'), /AppBootSplash|RoutePageSkeleton/);

  const viteSrc = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf-8');
  assert.match(viteSrc, /cssCodeSplit:\s*false/);
  assert.match(viteSrc, /data-cfasync="false"/);
  assert.doesNotMatch(viteSrc, /media="print" onload="this\.media='all'"/);

  const prerenderSrc = fs.readFileSync(path.resolve(process.cwd(), 'scripts/prerender.mjs'), 'utf-8');
  assert.doesNotMatch(prerenderSrc, /<div id="root">\\n\$\{bodyHtml\}/);
  assert.match(prerenderSrc, /const marker = '<div id="root"><\/div>'/);
  assert.match(prerenderSrc, /return html\.replace\(marker, \(\) => '<div id="root"><style>\.boardly-prerender-shell/);
  assert.match(prerenderSrc, /\+ bodyHtml \+ '<\/div>'/);
  const mountSource = prerenderSrc.slice(prerenderSrc.indexOf("const marker = '<div id=\"root\"></div>'"), prerenderSrc.indexOf('function writeHtmlForRoute'));
  assert.doesNotMatch(mountSource, /display:\s*none|clip-path:\s*inset/i, 'Mount renders the visible article rather than hidden duplicate content');
});

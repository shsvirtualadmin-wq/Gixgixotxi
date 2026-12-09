import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { handlePublicAdsApiRequest } from '../functions/api/ads/[[path]].ts';
import { handleAdminAdsApiRequest } from '../functions/api/admin/ads/[[path]].ts';
import { createDefaultAdsConfig } from '../src/config/ads.ts';

function makeD1(config: ReturnType<typeof createDefaultAdsConfig>, writes: boolean) {
  let stored = JSON.stringify(config);
  return {
    batch: async () => [],
    prepare() {
      let bound: unknown[];
      return {
        bind(...values: unknown[]) { bound = values; return this; },
        async first<T>() { return { config_json: stored } as T; },
        async all<T>() { return { results: [] as T[] }; },
        async run() {
          if (!writes) return { success: false };
          stored = String(bound[1]);
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
  };
}

test('admin save + public aliases agree when either durable store is stale, and return an error when neither saves', async (t) => {
  const previous = { ...createDefaultAdsConfig(), adsEnabled: true, updatedAt: '2025-01-01T00:00:00.000Z' };
  for (const [name, d1Success, fsSuccess] of [
    ['D1 only', true, false],
    ['Firestore only', false, true],
    ['both', true, true],
    ['neither', false, false],
  ] as const) {
    await t.test(name, async (inner) => {
      const env = { DB: makeD1(previous, d1Success) };
      let fsFields = {
        adsEnabled: { booleanValue: true },
        updatedAt: { stringValue: previous.updatedAt },
      };
      inner.mock.method(globalThis, 'fetch', async (target: string, options?: RequestInit) => {
        assert.equal(new URL(target).hostname, 'firestore.googleapis.com');
        if (options?.method === 'PATCH') {
          if (!fsSuccess) return new Response('{}', { status: 403 });
          fsFields = JSON.parse(String(options.body)).fields;
        }
        return Response.json({ fields: fsFields });
      });
      const request = new Request('https://boardly.invalid/api/admin/ads/config', {
        method: 'PUT',
        headers: { Authorization: 'Bearer synthetic-admin-test', 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: { ...previous, adsEnabled: false } }),
      });
      const result = await handleAdminAdsApiRequest({
        request,
        env,
        tokenVerifierOverride: async () => ({ uid: 'fixture', emailVerified: true, admin: true }),
      });
      const saved = d1Success || fsSuccess;
      assert.equal(result.status, saved ? 200 : 503);
      assert.equal((await result.json()).ok, saved);

      for (const pathname of ['/api/ads/config', '/api/placements/config?v=2']) {
        const publicResponse = await handlePublicAdsApiRequest({
          request: new Request('https://boardly.invalid' + pathname),
          env,
        });
        assert.equal(publicResponse.status, 200);
        assert.match(publicResponse.headers.get('Cache-Control') || '', /no-store/);
        assert.equal((await publicResponse.json()).config.adsEnabled, !saved);
      }
    });
  }
});

test('every admin plan number input is associated with its field label', () => {
  const source = readFileSync(new URL('../src/pages/admin/AdminPlansPage.tsx', import.meta.url), 'utf8');
  const matches = [...source.matchAll(/<input\s+id="(plans-[a-zA-Z]+)"\s+type="number"/g)];
  assert.equal(matches.length, 11);
  for (const [, id] of matches) assert.ok(source.includes(`htmlFor="${id}"`));
  assert.match(source, /Annual preview \(\{parsed.annualDiscountPct\}% discount\)/);
});

test('browser config starts paused, bypasses HTTP cache and does not regress after an outage or stale mirror', async (t) => {
  const service = await import('../src/services/adsConfigService.ts');
  const candidate = { ...createDefaultAdsConfig(), updatedAt: '2026-01-01T00:00:00.000Z' };
  let next: Response | null = null;
  const fetchStub = t.mock.method(globalThis, 'fetch', async (target: string, options?: RequestInit) => {
    assert.ok(target.startsWith('/api/') && target.endsWith('?v=2'));
    assert.equal(options?.cache, 'no-store');
    return next?.clone() ?? Response.json({ ok: false }, { status: 503 });
  });
  assert.equal(service.getCachedAdsConfigSync().adsEnabled, false);
  assert.equal((await service.fetchPublicAdsConfig()).adsEnabled, false);
  const afterOutage = fetchStub.mock.callCount();
  next = Response.json({ ok: true, config: candidate });
  assert.equal((await service.fetchPublicAdsConfig()).adsEnabled, true);
  assert.equal(fetchStub.mock.callCount(), afterOutage + 1);
  next = Response.json({
    ok: true,
    config: { ...candidate, adsEnabled: false, updatedAt: '2026-02-01T00:00:00.000Z' },
  });
  assert.equal((await service.fetchPublicAdsConfig(true)).adsEnabled, false);
  next = Response.json({ ok: true, config: candidate });
  assert.equal((await service.fetchPublicAdsConfig(true)).adsEnabled, false);
  assert.equal(service.getCachedAdsConfigSync().adsEnabled, false);
});

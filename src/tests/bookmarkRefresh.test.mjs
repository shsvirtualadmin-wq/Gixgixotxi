import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { build } from 'esbuild';

async function loadBookmarkedFormulaReader() {
  const { outputFiles } = await build({
    entryPoints: ['src/services/formulaVaultService.ts'],
    bundle: true, write: false, format: 'esm', platform: 'node',
    plugins: [{
      name: 'bookmark-api-fixture',
      setup(plugin) {
        plugin.onResolve({ filter: /^\.\.\/lib\/(firebase|math|api)$/ }, ({ path }) => ({
          path, namespace: 'bookmark-api-fixture',
        }));
        plugin.onLoad({ filter: /.*/, namespace: 'bookmark-api-fixture' }, ({ path }) => ({
          contents: path.endsWith('firebase')
            ? 'export const auth = { currentUser: null };'
            : path.endsWith('api') ? 'export const getStoredGuestSessionToken = () => null;' : 'export const validateMath = () => true;',
        }));
      },
    }],
  });
  const { fetchBookmarkedFormulas } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
  return fetchBookmarkedFormulas;
}

test('a failed formula request is not reported as an empty bookmark list', async () => {
  const fetchBookmarkedFormulas = await loadBookmarkedFormulaReader();
  const originalFetch = globalThis.fetch;
  try {
    let res;
    globalThis.fetch = async (path) => {
      assert.equal(path, '/api/formulas/bookmarks');
      return res;
    };
    res = globalThis.Response.json({ success: false }, { status: 503 });
    await assert.rejects(fetchBookmarkedFormulas(), /could not load/i);
    res = globalThis.Response.json({ success: true, bookmarks: [] });
    assert.deepEqual(await fetchBookmarkedFormulas(), []);
    res = globalThis.Response.json({ success: true, bookmarks: [{ id: 'kinematics' }] });
    assert.deepEqual(await fetchBookmarkedFormulas(), [{ id: 'kinematics' }]);
    res = globalThis.Response.json({ success: true });
    await assert.rejects(fetchBookmarkedFormulas(), /did not load/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('partial refresh preserves the previous list and reported emptiness stays distinct', async () => {
  const { outputFiles } = await build({
    entryPoints: ['src/utils/bookmarkRefresh.ts'],
    bundle: true, write: false, format: 'esm', platform: 'node',
  });
  const { mergeBookmarkRefresh, bookmarkRefreshMessage } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
  const old = { items: [{ id: 'kinematics' }], unavailable: false };
  const [formulas, posts] = await Promise.allSettled([
    Promise.reject(new Error('unavailable')),
    Promise.resolve([{ id: 'study-notes' }]),
  ]);
  const formulaState = mergeBookmarkRefresh(old, formulas);
  assert.deepEqual(formulaState, { items: old.items, unavailable: true });
  assert.deepEqual(mergeBookmarkRefresh({ items: [], unavailable: false }, posts), {
    items: [{ id: 'study-notes' }], unavailable: false,
  });
  assert.match(bookmarkRefreshMessage(true, false), /saved formulas/);
  assert.match(bookmarkRefreshMessage(false, true), /Commons posts/);
  assert.match(bookmarkRefreshMessage(true, true), /your bookmarks/);
  assert.equal(bookmarkRefreshMessage(false, false), null);
  assert.deepEqual(mergeBookmarkRefresh(formulaState, { status: 'fulfilled', value: [] }), {
    items: [], unavailable: false,
  });
});

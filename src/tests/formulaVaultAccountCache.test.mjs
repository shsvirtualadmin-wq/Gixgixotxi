import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { build } from 'esbuild';

test('Formula Vault only reuses data from the current account and session', async () => {
  const { outputFiles } = await build({
    entryPoints: ['src/services/formulaVaultService.ts'],
    bundle: true, write: false, format: 'esm', platform: 'node',
    plugins: [{
      name: 'formula-account-fixture',
      setup(plugin) {
        plugin.onResolve({ filter: /^\.\.\/lib\/(firebase|math|api)$/ }, ({ path }) => ({
          path, namespace: 'formula-account-fixture',
        }));
        plugin.onLoad({ filter: /.*/, namespace: 'formula-account-fixture' }, ({ path }) => ({
          contents: path.endsWith('firebase') ? 'export const auth = globalThis.formulaAccountFixture;' : path.endsWith('api') ? 'export const getStoredGuestSessionToken = () => null;' : 'export const validateMath = () => true;',
        }));
      },
    }],
  });
  const originalFetch = globalThis.fetch;
  const user = (uid) => ({ uid, getIdToken: async () => uid });
  const alice = user('student-a');
  const bob = user('student-b');
  const auth = { currentUser: alice };
  const calls = [];
  const markers = new Map([['student-a', ['kinematics']], ['student-b', ['algebra']]]);
  let pending;
  globalThis.formulaAccountFixture = auth;
  globalThis.fetch = async (path, options) => {
    const uid = options.headers.Authorization?.replace('Bearer ', '');
    calls.push({ path, uid });
    if (pending) {
      const wait = pending;
      pending = undefined;
      await wait;
    }
    if (path.endsWith('/bookmarks/toggle')) {
      return globalThis.Response.json({ success: true, bookmarked: false, bookmarkedIds: [] });
    }
    return globalThis.Response.json({ success: true, categories: [], chapters: [],
      isGuest: !uid, bookmarkedIds: markers.get(uid) ?? [] });
  };

  try {
    const { fetchFormulaVaultOverview, toggleFormulaBookmark } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
    const current = async () => (await fetchFormulaVaultOverview()).bookmarkedIds;
    assert.deepEqual(await current(), ['kinematics']);
    assert.deepEqual(await current(), ['kinematics']);
    assert.equal(calls.length, 1);

    auth.currentUser = bob;
    assert.deepEqual(await current(), ['algebra']);
    assert.equal(calls.length, 2);

    // Finish a prior account's refresh after the new account has loaded.
    auth.currentUser = alice;
    let resume;
    pending = new Promise((resolve) => { resume = resolve; });
    const oldRead = fetchFormulaVaultOverview({ forceRefresh: true });
    await setImmediate();
    auth.currentUser = bob;
    assert.deepEqual(await current(), ['algebra']);
    resume();
    await oldRead;
    const countAfterSwitch = calls.length;
    assert.deepEqual(await current(), ['algebra']);
    assert.equal(calls.length, countAfterSwitch);

    // A bookmark change also remains bound to the account that started it.
    auth.currentUser = alice;
    pending = new Promise((resolve) => { resume = resolve; });
    const priorToggle = toggleFormulaBookmark('kinematics');
    await setImmediate();
    auth.currentUser = bob;
    assert.deepEqual(await current(), ['algebra']);
    resume();
    await priorToggle;
    assert.deepEqual(await current(), ['algebra']);

    // If token lookup fails, the guest fallback must not be cached under the account.
    const restored = user('student-b');
    auth.currentUser = restored;
    restored.getIdToken = async () => { throw new Error('temporarily unavailable'); };
    assert.equal((await fetchFormulaVaultOverview()).isGuest, true);
    restored.getIdToken = async () => 'student-b';
    assert.deepEqual(await current(), ['algebra']);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.formulaAccountFixture;
  }
});

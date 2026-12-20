import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readKobanBalance } from '../src/utils/readKobanBalance.ts';

test('a funded wallet does not wait for the rest of the inventory or the private fallback document', async () => {
  const never = new Promise<null>(() => {});
  const result = await Promise.race([
    readKobanBalance(Promise.resolve({ balance: 20900 }), never),
    new Promise(resolve => setTimeout(() => resolve(null), 100)),
  ]);
  assert.equal(result, 20900);
});

test('the private user balance works when the wallet service cannot read a wallet', async () => {
  assert.equal(await readKobanBalance(Promise.reject(new Error('unavailable')), Promise.resolve({ kobanBalance: 20900 })), 20900);
});

test('confirmed zero is distinct from partial or missing financial data', async () => {
  const error = () => Promise.reject(new Error('unavailable'));
  assert.equal(await readKobanBalance(Promise.resolve({ balance: 0 }), error()), null);
  assert.equal(await readKobanBalance(Promise.resolve(null), Promise.resolve(null)), null);
  assert.equal(await readKobanBalance(Promise.resolve({ balance: 0 }), Promise.resolve(null)), 0);
  assert.equal(await readKobanBalance(Promise.resolve({ balance: 0 }), Promise.resolve({ kobans: 82 })), 82);
});

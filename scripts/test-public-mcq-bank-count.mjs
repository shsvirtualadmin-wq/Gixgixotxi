import test from 'node:test';
import assert from 'node:assert/strict';
import { readPublicMcqBankCount } from '../src/lib/publicMcqBankCount.ts';

test('adds every registered bank including new banks, zero-count banks and national tests', () => {
  assert.equal(readPublicMcqBankCount({ success: true, universities: [
    {id: 'uni_nust', mcq_count: 2800}, {id: 'uni_fast', mcq_count: 3000},
    {id: 'uni_new', mcq_count: 17}, {id: 'uni_sat', mcq_count: 500},
    {id: 'uni_soon', mcq_count: 0},
  ] }), 6317);
});
test('changes totals for imports and deletions rather than using hardcoded values', () => {
  const payload = { success: true, universities: [{ id: 'uni_a', mcq_count: 15 }] };
  assert.equal(readPublicMcqBankCount(payload), 15);
  payload.universities[0].mcq_count = 25;
  assert.equal(readPublicMcqBankCount(payload), 25);
  payload.universities[0].mcq_count = 0;
  assert.equal(readPublicMcqBankCount(payload), 0);
});
test('rejects unavailable, malformed, partial or duplicate data rather than showing a false total', () => {
  for (const payload of [null, {}, { success: false, universities: [] },
    { success: true, universities: [{id: 'one'}] },
    { success: true, universities: [{id: 'one', mcq_count: -1}] },
    { success: true, universities: [{id: 'one', mcq_count: '1'}] },
    { success: true, universities: [{id: 'one', mcq_count: 1}, {id: 'one', mcq_count: 1}] },
  ]) assert.throws(() => readPublicMcqBankCount(payload));
});

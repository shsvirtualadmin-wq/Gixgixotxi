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

import { publicMcqCountFrame, readCachedPublicMcqTotal, VERIFIED_PUBLIC_MCQ_SNAPSHOT } from '../src/lib/publicMcqBankCount.ts';
test('immediately starts 1, 2, 3 and finishes at exact verified count', () => {
  assert.equal(publicMcqCountFrame(1, 53280, 0), 1);
  assert.equal(publicMcqCountFrame(1, 53280, 40), 2);
  assert.equal(publicMcqCountFrame(1, 53280, 80), 3);
  let before = 0;
  for (let t = 0; t <= 1800; t += 10) {
    const next = publicMcqCountFrame(1, 53280, t);
    assert.ok(next >= before && next <= 53280);
    before = next;
  }
  assert.equal(before, 53280);
  assert.equal(publicMcqCountFrame(53280, 53380, 650, 650), 53380);
  assert.equal(publicMcqCountFrame(53380, 53280, 650, 650), 53280);
});
test('only accepts verified cached snapshot, retains verified fallback on invalid input', () => {
  const when = VERIFIED_PUBLIC_MCQ_SNAPSHOT.verifiedAt;
  assert.equal(readCachedPublicMcqTotal(null).count, 53280);
  assert.equal(readCachedPublicMcqTotal('bad').count, 53280);
  assert.equal(readCachedPublicMcqTotal(JSON.stringify({count: 53380, verifiedAt: when+15}), when+30).count, 53380);
  assert.equal(readCachedPublicMcqTotal(JSON.stringify({count: 1, verifiedAt: when-1}), when+30).count, 53280);
  assert.equal(readCachedPublicMcqTotal(JSON.stringify({count: 999, verifiedAt: when+31}), when+30).count, 53280);
  assert.throws(() => readPublicMcqBankCount({success:true, storageComplete:false, universities:[{id:'a',mcq_count:1}]}));
});

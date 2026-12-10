import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findPracticeUniversityBank, selectPracticeUniversityBank } from '../src/utils/practiceUniversityBank.ts';

const fast = { id:'uni_fast_nuces', slug:'fast-nuces', name:'FAST-NUCES', mcq_count:1530 };
const nust = { id:'uni_nust_net', slug:'nust-net', name:'NUST (NET)', mcq_count:1479 };
const banks = [fast,nust];

test('NUST deep links match their actual bank before and after the catalogue loads', () => {
  for (const query of ['NUST',' Net ', 'NUST NET','NUST (NET)','nust-net','uni_nust_net']) {
    assert.equal(selectPracticeUniversityBank(banks, query, fast.slug), nust);
    assert.equal(findPracticeUniversityBank(banks, query), nust);
    assert.equal(selectPracticeUniversityBank([fast], query, fast.slug), null);
  }
});

test('explicit unavailable banks don’t silently practice a different exam', () => {
  assert.equal(selectPracticeUniversityBank(banks, 'unknown', nust.slug), null);
  assert.equal(selectPracticeUniversityBank(banks, 'nust', fast.slug), nust);
  assert.equal(selectPracticeUniversityBank(banks, fast.slug, nust.slug), fast);
});

test('ordinary visits still honor preferences or use the first live bank', () => {
  assert.equal(selectPracticeUniversityBank(banks, null, 'NUST'), nust);
  assert.equal(selectPracticeUniversityBank(banks, 'Any', 'Any'), fast);
  assert.equal(selectPracticeUniversityBank(banks, null, ''), fast);
  assert.equal(selectPracticeUniversityBank([], null, ''), null);
});

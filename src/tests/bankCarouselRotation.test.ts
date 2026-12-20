import assert from 'node:assert/strict';
import test from 'node:test';
import { BANK_CAROUSEL_DWELL_MS, nextBankCarouselSnap } from '../components/dashboard/home/bankCarouselRotation';

test('the gallery advances one reachable bank at a time with a readable pause', () => {
  assert.equal(BANK_CAROUSEL_DWELL_MS, 6500);
  assert.deepEqual(nextBankCarouselSnap([0, 225, 480], 0, 1), { index: 1, direction: 1 });
  assert.deepEqual(nextBankCarouselSnap([0, 225, 480], 1, -1), { index: 0, direction: -1 });
});
test('the automatic slide reverses at either end without jumping', () => {
  assert.deepEqual(nextBankCarouselSnap([0, 225, 480], 2, 1), { index: 1, direction: -1 });
  assert.deepEqual(nextBankCarouselSnap([0, 225, 480], 0, -1), { index: 1, direction: 1 });
});
test('desktop clamped edges and non-scrollable lists never stall or scroll in place', () => {
  assert.deepEqual(nextBankCarouselSnap([0, 0, 0, 200], 0, 1), { index: 3, direction: 1 });
  assert.deepEqual(nextBankCarouselSnap([0, 200, 400, 400], 2, 1), { index: 1, direction: -1 });
  assert.equal(nextBankCarouselSnap([0, 0], 0, 1), null);
  assert.equal(nextBankCarouselSnap([], 0, 1), null);
});

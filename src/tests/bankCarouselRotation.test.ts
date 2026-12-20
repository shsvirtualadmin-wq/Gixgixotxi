import assert from 'node:assert/strict';
import test from 'node:test';
import { BANK_CAROUSEL_TAP_HOLD_MS, advanceBankCarousel } from '../components/dashboard/home/bankCarouselRotation';

test('moves continuously in either direction and briefly holds after interaction', () => {
  assert.equal(BANK_CAROUSEL_TAP_HOLD_MS, 4500);
  assert.ok(advanceBankCarousel(12, 1, 400, 16).offset > 12);
  assert.ok(advanceBankCarousel(12, -1, 400, 16).offset < 12);
});
test('reverses at both boundaries instead of jumping', () => {
  const right = advanceBankCarousel(399.8, 1, 400, 16);
  assert.equal(right.direction, -1);
  assert.ok(right.offset > 399 && right.offset <= 400);
  const left = advanceBankCarousel(.2, -1, 400, 16);
  assert.equal(left.direction, 1);
  assert.ok(left.offset >= 0 && left.offset < 1);
});
test('does not leap after a long frame or move a stationary desktop grid', () => {
  assert.ok(advanceBankCarousel(100, 1, 400, 5000).offset < 102);
  assert.deepEqual(advanceBankCarousel(0, 1, 0, 16), { offset: 0, direction: 1 });
});

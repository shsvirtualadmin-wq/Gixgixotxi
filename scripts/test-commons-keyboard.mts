import assert from 'node:assert/strict';
import test from 'node:test';
import { menuItemIndex, tabCrossesPanel } from '../src/components/commons/v2/commonsKeyboard.ts';

test('More options moves, wraps, and supports Home/End without hijacking Enter', () => {
  assert.equal(menuItemIndex('ArrowDown', 0, 2), 1);
  assert.equal(menuItemIndex('ArrowDown', 1, 2), 0);
  assert.equal(menuItemIndex('ArrowUp', 0, 2), 1);
  assert.equal(menuItemIndex('ArrowUp', -1, 3), 2);
  assert.equal(menuItemIndex('Home', 2, 3), 0);
  assert.equal(menuItemIndex('End', 0, 3), 2);
  assert.equal(menuItemIndex('Enter', 0, 2), null);
  assert.equal(menuItemIndex('ArrowDown', -1, 0), null);
});

test('only first/last or unfocused positions cross the search panel boundary', () => {
  assert.equal(tabCrossesPanel(true, 0, 2), true);
  assert.equal(tabCrossesPanel(false, 1, 2), true);
  assert.equal(tabCrossesPanel(true, 1, 2), false);
  assert.equal(tabCrossesPanel(false, 0, 2), false);
  assert.equal(tabCrossesPanel(false, -1, 0), true);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listMaterialFilterValues, matchesMaterialFilter, normalizeMaterialBoard, normalizeMaterialClass } from '../src/utils/studyMaterialFilters.ts';

test('legacy board and class labels collapse into the correct filters', () => {
  for (const className of ['Grade 12', 'HSSC-II', '2nd Year', 'Class 12']) assert.equal(normalizeMaterialClass(className), 'Class 12');
  assert.equal(normalizeMaterialClass('HSSC-I'), 'Class 11');
  assert.equal(normalizeMaterialClass('All Classes'), 'all');
  for (const board of ['Federal', 'FBISE', 'federal board']) assert.equal(normalizeMaterialBoard(board), 'Federal Board');
  assert.equal(normalizeMaterialBoard('Sindh'), 'Sindh Board');
  assert.equal(normalizeMaterialBoard('All Boards'), 'all');
});
test('filters match exact normalized values without treating untagged resources as tagged', () => {
  assert.equal(matchesMaterialFilter('Class 12', 'class 12'), true);
  assert.equal(matchesMaterialFilter('Class 11', 'Class 12'), false);
  assert.equal(matchesMaterialFilter('all', 'Class 12'), false);
  assert.equal(matchesMaterialFilter('Class 11', 'all'), true);
  assert.deepEqual(listMaterialFilterValues(['Class 12','Class 9','class 12','all']), ['Class 9','Class 12']);
});

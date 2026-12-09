import assert from 'node:assert/strict';
import test from 'node:test';
import { commonsCommentText, commonsPostBadge, commonsViewerFlag } from '../lib/commonsDisplay';

test('old saved and vote values display as false, not truthy string flags', () => {
  for (const value of [false, 0, '0', 'false', ' FALSE ']) {
    assert.equal(commonsViewerFlag(value), false);
  }
  for (const value of [true, 1, '1', 'true', ' TRUE ']) {
    assert.equal(commonsViewerFlag(value), true);
  }
  for (const value of [undefined, null, '', 2, {}, 'unknown']) {
    assert.equal(commonsViewerFlag(value), undefined);
  }
});

test('legacy comment text survives an empty primary field without trimming its formatting', () => {
  assert.equal(commonsCommentText('', '\n reply\n', 'older'), '\n reply\n');
  assert.equal(commonsCommentText(' ', null, 'original comment'), 'original comment');
  assert.equal(commonsCommentText('current', 'older'), 'current');
  assert.equal(commonsCommentText({}, undefined), '');
});

test('legacy study tips and formulas keep their badges, with a safe unknown-type fallback', () => {
  assert.equal(commonsPostBadge('study_tip', false), 'Study Tip');
  assert.equal(commonsPostBadge('formula_sheet', true), 'Formulas');
  assert.equal(commonsPostBadge('notes', true), 'News');
  assert.equal(commonsPostBadge('constructor', false), 'Notes');
});

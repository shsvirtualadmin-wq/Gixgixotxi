import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requireCompleteLinkedResult, requireLinkedInventory} from '../src/utils/linkedPracticeIntegrity.ts';

test('a partial donor inventory cannot be cached or shown as an authoritative count', () => {
  assert.throws(() => requireLinkedInventory({ storageComplete: false, subjects: [{ total: 24 }] }, 4700), /unavailable/);
  assert.throws(() => requireLinkedInventory({ storageComplete: true, subjects: [] }, 4700), /inventory unavailable/);
  const result = { storageComplete: true, subjects: [{ total: 4700 }] };
  assert.equal(requireLinkedInventory(result, 4700), result);
});

test('a disconnected provider cannot silently start a shortened linked practice session', () => {
  assert.throws(() => requireCompleteLinkedResult({ storageComplete: false, mcqs: [{id:'d1-1'}] }), /unavailable/);
  const complete = { storageComplete: true, mcqs: [{id:'external-1'}, {id:'d1-1'}] };
  assert.equal(requireCompleteLinkedResult(complete), complete);
});

test('an empty verified source is legitimate only if the bank has no advertised questions', () => {
  const empty = { storageComplete: true, subjects: [] };
  assert.equal(requireLinkedInventory(empty, 0), empty);
  assert.throws(() => requireLinkedInventory(empty, 1), /inventory unavailable/);
});

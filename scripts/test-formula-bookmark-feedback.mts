import assert from 'node:assert/strict';
import test from 'node:test';
import { formulaBookmarkButtonState, runFormulaBookmarkUpdate, type PendingFormulaBookmark } from '../src/utils/formulaBookmarkFeedback.ts';

test('save acknowledges immediately, ignores concurrent clicks, and waits for confirmation', async () => {
  const lock: { current: PendingFormulaBookmark | null } = { current: null };
  const calls: string[] = [];
  const events: unknown[] = [];
  const response = Promise.withResolvers<{ bookmarked: boolean; bookmarkedIds: string[] }>();
  const request = (id: string) => { calls.push(id); return response.promise; };
  const cb = { pending: (op: unknown) => events.push(op), success: (value: unknown) => events.push(value), failure: () => assert.fail() };
  const first = runFormulaBookmarkUpdate(lock, { id: 'a', wasSaved: false }, request, cb);
  assert.equal(formulaBookmarkButtonState('a', 'Integration by Parts', false, lock.current).text, 'Saving…');
  assert.equal(formulaBookmarkButtonState('b', 'Euler', false, lock.current).disabled, true);
  await runFormulaBookmarkUpdate(lock, { id: 'a', wasSaved: false }, request, cb);
  await runFormulaBookmarkUpdate(lock, { id: 'b', wasSaved: false }, request, cb);
  assert.deepEqual(calls, ['a']);
  assert.equal(events.length, 1);
  response.resolve({ bookmarked: true, bookmarkedIds: ['a'] });
  await first;
  assert.deepEqual(events, [{ id: 'a', wasSaved: false }, { bookmarked: true, bookmarkedIds: ['a'] }, null]);
  assert.equal(formulaBookmarkButtonState('a', 'Integration by Parts', true, lock.current).text, 'Saved');
});

test('a failed remove leaves the confirmed state intact and unlocks the next attempt', async () => {
  const lock: { current: PendingFormulaBookmark | null } = { current: null };
  let attempts = 0;
  let failures = 0;
  let confirmed = true;
  const callbacks = {
    pending: (_operation: PendingFormulaBookmark | null) => {},
    success: (result: { bookmarked: boolean }) => { confirmed = result.bookmarked; },
    failure: () => { failures++; },
  };
  const request = async () => {
    attempts++;
    if (attempts === 1) throw Error('Network error');
    return { bookmarked: false, bookmarkedIds: [] };
  };
  const remove = { id: 'a', wasSaved: true };
  const failed = runFormulaBookmarkUpdate(lock, remove, request, callbacks);
  assert.equal(formulaBookmarkButtonState('a', 'Integration by Parts', true, lock.current).text, 'Removing…');
  await failed;
  assert.equal(failures, 1);
  assert.equal(confirmed, true);
  assert.equal(lock.current, null);
  await runFormulaBookmarkUpdate(lock, remove, request, callbacks);
  assert.equal(confirmed, false);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveProfileFollowPage } from '../src/utils/profileFollowPage.ts';

const owner = 'profile-owner';
const first = { offset: 0 };
const mirror = (ids: string[], nextOffset: number | null = null) => ({
  ids, users: ids.map(uid => ({ uid })), nextOffset,
  aliasMap: { 'legacy-one': 'one' }, excludedAliasIds: [owner, 'legacy-one'],
});

test('five followers use five unique members, including an unmirrored edge', () => {
  const r = resolveProfileFollowPage(owner, mirror(['one','two','three','four']), {
    ids: [owner,'one','legacy-one','two','five'], next: null,
  }, first);
  assert.deepEqual(r.ids, ['one','two','three','four','five']);
  assert.equal(r.exactTotal, 5);
});

test('real following is recovered even when omitted from the stored counter or mirror', () => {
  const r = resolveProfileFollowPage(owner, mirror([]), { ids: ['one'], next: null }, first);
  assert.equal(r.exactTotal, 1);
});

test('one slow source keeps the successful rows and retains the failed cursor for retry', () => {
  const r = resolveProfileFollowPage(owner, null, { ids: ['one'], next: null }, first);
  assert.deepEqual(r.ids, ['one']);
  assert.equal(r.exactTotal, null);
  assert.equal(r.partial, true);
  assert.equal(r.next.offset, 0);
  const s = resolveProfileFollowPage(owner, mirror(['two']), null, r.next);
  assert.deepEqual(s.ids, ['two']);
  assert.equal(s.partial, false);
});

test('empty partial responses cannot masquerade as exact zero; two complete empty reads can', () => {
  assert.equal(resolveProfileFollowPage(owner, mirror([]), null, first).exactTotal, null);
  assert.equal(resolveProfileFollowPage(owner, mirror([]), {ids: [], next: null}, first).exactTotal, 0);
});

test('pagination preserves independent cursors without treating the first page as a total', () => {
  const r = resolveProfileFollowPage(owner, mirror(['one'], 10), {ids: ['two'], next: 'after-two'}, first);
  assert.deepEqual(r.next, {offset: 10, after: 'after-two'});
  assert.equal(r.exactTotal, null);
});

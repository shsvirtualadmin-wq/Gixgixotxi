import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/admin/UserOverrideDrawer.tsx', 'utf8');
test('role and suspension edits do not resend stale plan fields', () => {
  const start = source.indexOf('const roleUpdates: Partial<UserProfile>');
  const end = source.indexOf('refreshActiveGrants()', start);
  const block = source.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(block.includes('role: updates.role'));
  assert.ok(block.includes('suspended: updates.suspended'));
  assert.ok(block.includes('user.email, roleUpdates, previous'));
  assert.ok(!block.includes('user.email, updates, previous'));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/admin/AdminLayout.tsx', 'utf8');
test('admin queue badges refresh on mount, focus and while visible', () => {
  assert.ok(source.includes('void loadBadges(true);'));
  assert.ok(source.includes('window.setInterval(refreshVisible, 90_000)'));
  assert.ok(source.includes("window.addEventListener('focus', refreshVisible)"));
  assert.ok(source.includes('window.clearInterval(refreshTimer)'));
});

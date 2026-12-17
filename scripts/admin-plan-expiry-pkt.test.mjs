import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const drawer = readFileSync('src/components/admin/UserOverrideDrawer.tsx', 'utf8');

test('custom plan expiry includes the full selected calendar day in Pakistan time', () => {
  assert.ok(drawer.includes('T23:59:59.999+05:00'));
  assert.ok(!drawer.includes('T23:59:59.000Z'));
});

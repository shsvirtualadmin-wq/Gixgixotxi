import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync('src/services/adminService.ts', 'utf8');
const preview = service.slice(service.indexOf('export async function previewResetUsers'), service.indexOf('export async function executeResetAllUsers'));
const reset = service.slice(service.indexOf('export async function executeResetAllUsers'), service.indexOf('export async function fetchUsers'));

test('bulk reset preview protects every known superadmin representation', () => {
  assert.match(preview, /role === 'superadmin'/);
  assert.match(preview, /data\.isSuperAdmin === true/);
  assert.match(preview, /data as any\)\.superAdmin === true/);
  assert.match(preview, /currentUid && d\.id === currentUid/);
});

test('legacy client bulk reset fails closed instead of partially deleting account records', () => {
  assert.match(reset, /Bulk account reset is disabled/);
  assert.doesNotMatch(reset, /writeBatch\(db\)/);
  assert.doesNotMatch(reset, /delete\(doc\(db, 'users'/);
});

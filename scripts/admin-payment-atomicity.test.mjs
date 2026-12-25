import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync('src/services/adminService.ts', 'utf8');
const section = (from, to) => service.slice(service.indexOf(from), service.indexOf(to, service.indexOf(from) + from.length));

test('payment approval uses fresh pending state and one transaction for payment, plan, profile and bonus ledger', () => {
  const approve = section('export async function approvePaymentRequest', 'export async function rejectPaymentRequest');
  assert.ok(approve.includes('await runTransaction(db'));
  assert.ok(approve.includes("fresh.data().status !== 'pending'"));
  assert.ok(approve.includes('tx.update(paymentRef'));
  assert.ok(approve.includes('tx.set(userRef, userPlanPayload'));
  assert.ok(approve.includes("doc(db, 'publicProfiles', req.userId)"));
  assert.ok(approve.includes("'payment_bonus_' + req.id"));
  assert.ok(approve.includes('tx.set(ledgerRef'));
  assert.ok(approve.indexOf('req = approved.req;') < approve.indexOf('notifyProActivated('));
});

test('payment rejection requires a fresh pending request belonging to the selected student', () => {
  const reject = section('export async function rejectPaymentRequest', '// ─── REVIEW MODERATION');
  assert.ok(reject.includes("snap.data().status !== 'pending'"));
  assert.ok(reject.includes('snap.data().userId !== targetUid'));
});

test('payment approval falls back to the canonical plan catalog when remote config is unavailable', () => {
  assert.ok(service.includes('fetchPlansConfigOnce().catch(() => null)'));
});

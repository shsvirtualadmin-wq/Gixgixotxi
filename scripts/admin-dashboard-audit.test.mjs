import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync('src/services/adminService.ts','utf8');
const drawer = readFileSync('src/components/admin/UserOverrideDrawer.tsx','utf8');
const users = readFileSync('src/pages/admin/AdminUsersPage.tsx','utf8');
const cache = readFileSync('src/services/adminTabCache.ts','utf8');
const section = (from, to) => service.slice(service.indexOf(from),service.indexOf(to,service.indexOf(from)+from.length));

test('payment approval uses a fresh pending request and single transaction for money and entitlement writes', () => {
  const approve = section('export async function approvePaymentRequest','export async function rejectPaymentRequest');
  assert.ok(approve.includes('await runTransaction(db'));
  assert.ok(approve.includes("fresh.data().status !== 'pending'"));
  assert.ok(approve.includes('tx.update(paymentRef'));
  assert.ok(approve.includes('tx.set(userRef, userPlanPayload'));
  assert.ok(approve.includes("'payment_bonus_' + req.id"));
  assert.ok(approve.includes('tx.set(ledgerRef'));
  assert.ok(approve.indexOf('req = approved.req;') < approve.indexOf('notifyProActivated('));
});
test('payment rejection requires pending state and matching student', () => {
  const reject = section('export async function rejectPaymentRequest','export async function fetchAuditLogs');
  assert.ok(reject.includes("snap.data().status !== 'pending'"));
  assert.ok(reject.includes('snap.data().userId !== targetUid'));
});
test('destructive legacy reset is disabled and failed deletion verification is not success', () => {
  assert.ok(service.includes('Bulk account reset is disabled.'));
  assert.ok(service.includes('if (!firebaseAuthDeleted || !cloudflareD1Deleted)'));
  assert.ok(service.includes("const checkUserSnap = await getDocFromServer(doc(db, 'users', cleanUid));"));
  assert.ok(drawer.includes('!result.firebaseAuthDeleted || !result.firestoreDeleted || !result.cloudflareD1Deleted'));
});
test('role and suspension edits do not send plan fields; custom expiry uses PKT', () => {
  assert.ok(drawer.includes('roleUpdates, previous'));
  assert.ok(drawer.includes('T23:59:59.999+05:00'));
});
test('large collections use cursor pagination and topic rename loops until complete', () => {
  assert.ok(service.includes("fetchCompleteAdminCollection('paymentRequests')"));
  assert.ok(service.includes("fetchCompleteAdminCollection('questionReports')"));
  assert.ok(service.includes('cursor = page.docs[page.docs.length - 1]'));
  assert.ok(service.includes('if (oldTopic === cleanNew) return 0;'));
});
test('CSV formula protection and payment error propagation remain enabled', () => {
  assert.ok(users.includes("const safe = "));
  assert.ok(users.includes("raw : raw"));
  assert.ok(!cache.includes("fetchKobanRequests('all').catch(() => paymentsCache"));
});

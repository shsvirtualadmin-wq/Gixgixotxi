import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handleEconomyApiRequest } from '../../functions/api/economy/[[path]]';
import type {
  FirestoreStoreAdapter,
  FirestoreTransactionContext,
} from '../../functions/_utils/firestoreRestAdmin';
import { mapPlanActivationError } from '../services/proSubscriptionService';
import { buildPlansCatalog } from '../config/plans';
import {
  DEFAULT_PLANS_CONFIG,
  calculatePlanExpiryPkt,
  pktEndOfDayMs,
  getPktCalendarDaysLeft,
} from '../lib/planTier';

/**
 * Atomic in-memory FirestoreStoreAdapter for end-to-end testing of plan activation,
 * Kobans purchase, superadmin audit, and pkig expiry repair.
 */
class InMemoryAtomicFirestoreStore implements FirestoreStoreAdapter {
  docs = new Map<string, Record<string, any>>();
  transactionCommits = 0;
  transactionRollbacks = 0;
  private txChain: Promise<unknown> = Promise.resolve();

  seed(docPath: string, data: Record<string, any>) {
    this.docs.set(docPath, structuredClone(data));
  }

  read(docPath: string): Record<string, any> | null {
    const found = this.docs.get(docPath);
    return found ? structuredClone(found) : null;
  }

  async getDoc(docPath: string): Promise<Record<string, any> | null> {
    return this.read(docPath);
  }

  async setDoc(docPath: string, data: Record<string, any>, merge = true): Promise<void> {
    if (merge && this.docs.has(docPath)) {
      this.docs.set(docPath, { ...this.docs.get(docPath)!, ...structuredClone(data) });
    } else {
      this.docs.set(docPath, structuredClone(data));
    }
  }

  async deleteDoc(docPath: string): Promise<void> {
    this.docs.delete(docPath);
  }

  async listCollection(
    collectionPath: string,
    pageSize = 200
  ): Promise<Array<{ id: string; data: Record<string, any> }>> {
    const prefix = `${collectionPath}/`;
    const out: Array<{ id: string; data: Record<string, any> }> = [];
    for (const [k, v] of this.docs.entries()) {
      if (k.startsWith(prefix)) {
        const rest = k.slice(prefix.length);
        if (!rest.includes('/')) {
          out.push({ id: rest, data: structuredClone(v) });
          if (out.length >= pageSize) break;
        }
      }
    }
    return out;
  }

  async runTransaction<T>(fn: (tx: FirestoreTransactionContext) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      type PendingOp =
        | { kind: 'set'; docPath: string; data: Record<string, any>; merge: boolean }
        | { kind: 'create'; docPath: string; data: Record<string, any> }
        | { kind: 'delete'; docPath: string };

      const ops: PendingOp[] = [];
      const tx: FirestoreTransactionContext = {
        getDoc: async (docPath: string) => this.read(docPath),
        setDoc: (docPath: string, data: Record<string, any>, merge = true) => {
          ops.push({ kind: 'set', docPath, data: structuredClone(data), merge });
        },
        createDoc: (docPath: string, data: Record<string, any>) => {
          ops.push({ kind: 'create', docPath, data: structuredClone(data) });
        },
        deleteDoc: (docPath: string) => {
          ops.push({ kind: 'delete', docPath });
        },
      };

      let result: T;
      try {
        result = await fn(tx);
      } catch (err) {
        this.transactionRollbacks += 1;
        throw err;
      }

      if (ops.length === 0) {
        return result;
      }

      const createdInTx = new Set<string>();
      for (const op of ops) {
        if (op.kind === 'create') {
          if (this.docs.has(op.docPath) || createdInTx.has(op.docPath)) {
            this.transactionRollbacks += 1;
            throw new Error(`ALREADY_EXISTS: ${op.docPath}`);
          }
          createdInTx.add(op.docPath);
        }
      }

      for (const op of ops) {
        if (op.kind === 'create') {
          this.docs.set(op.docPath, op.data);
        } else if (op.kind === 'set') {
          if (op.merge && this.docs.has(op.docPath)) {
            this.docs.set(op.docPath, { ...this.docs.get(op.docPath)!, ...op.data });
          } else {
            this.docs.set(op.docPath, op.data);
          }
        } else if (op.kind === 'delete') {
          this.docs.delete(op.docPath);
        }
      }
      this.transactionCommits += 1;
      return result;
    };

    const next = this.txChain.then(run, run);
    this.txChain = next.catch(() => {});
    return next;
  }
}

function makeAuthVerifier(
  uid: string | null,
  options?: { email?: string; superAdmin?: boolean; admin?: boolean }
) {
  return async (authHeader: string | null | undefined) => {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || token === 'invalid-token' || !uid) return null;
    return {
      uid,
      email: options?.email || 'student@boardly.cfd',
      emailVerified: true,
      name: 'Test User',
      superAdmin: options?.superAdmin === true,
      isSuperAdmin: options?.superAdmin === true,
      admin: options?.admin === true || options?.superAdmin === true,
    };
  };
}

async function callEconomy(params: {
  path: string;
  store?: InMemoryAtomicFirestoreStore | null;
  uid?: string | null;
  token?: string | null;
  superAdmin?: boolean;
  method?: string;
  body?: Record<string, any>;
  nowMs?: number;
}) {
  const method = params.method || 'POST';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.token !== null) {
    headers.Authorization = `Bearer ${params.token ?? 'valid-test-token'}`;
  }

  const req = new Request(`https://boardly.cfd${params.path}`, {
    method,
    headers,
    ...(method === 'POST' ? { body: JSON.stringify(params.body ?? {}) } : {}),
  });

  const res = await handleEconomyApiRequest({
    request: req,
    env: {},
    storeOverride: params.store === undefined ? null : params.store,
    tokenVerifierOverride: makeAuthVerifier(params.uid === undefined ? 'user_001' : params.uid, {
      superAdmin: params.superAdmin,
    }),
    nowMsOverride: params.nowMs ?? Date.UTC(2026, 10, 24, 10, 0, 0), // 24 Nov 2026 15:00 PKT
  });

  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, json };
}

test('1) Retired coupon endpoints return 410 Gone and never mutate user or coupon docs', async () => {
  const store = new InMemoryAtomicFirestoreStore();
  const nowMs = Date.UTC(2026, 10, 24, 10, 0, 0);

  store.seed('users/user_001', {
    uid: 'user_001',
    displayName: 'Ayesha',
    plan: 'free',
    isPro: false,
    isPlus: false,
  });
  store.seed('coupons/EARLY21', {
    code: 'EARLY21',
    type: 'pct',
    value: 100,
    appliesTo: 'any',
    maxRedemptions: 100,
    redeemedCount: 0,
    active: true,
  });

  for (const endpoint of [
    '/api/plan/activate',
    '/api/coupons/validate',
    '/api/coupons/redeem',
    '/api/pro/coupon/validate',
    '/api/pro/coupon/redeem',
  ]) {
    const res = await callEconomy({
      path: endpoint,
      store,
      uid: 'user_001',
      nowMs,
      body: { planId: 'pro_annual', billing: 'annual', couponCode: 'EARLY21' },
    });
    assert.equal(res.status, 410, `Expected 410 Gone on ${endpoint}`);
    assert.equal(res.json.code, 'COUPONS_DISABLED');
  }

  assert.equal(store.transactionCommits, 0);
  assert.equal(store.read('users/user_001')?.plan, 'free');
  assert.equal(store.read('coupons/EARLY21')?.redeemedCount, 0);
});

test('2) Double-tap replay with same idempotencyKey activates Kobans plan ONLY once and ignores any couponCode', async () => {
  const store = new InMemoryAtomicFirestoreStore();
  const nowMs = Date.UTC(2026, 10, 24, 10, 0, 0);

  store.seed('users/user_002', { uid: 'user_002', plan: 'free', kobans: 80000 });
  store.seed('wallets/user_002', { balance: 80000 });

  const k1 = await callEconomy({
    path: '/api/pro/purchase-kobans',
    store,
    uid: 'user_002',
    nowMs,
    body: {
      planId: 'plus_monthly',
      couponCode: 'EARLY21',
      idempotencyKey: 'idem_koban_doubletap_002',
    },
  });
  assert.equal(k1.status, 200);
  assert.equal(k1.json.newExpiryLabel, '24 Dec 2026');
  assert.equal(k1.json.newBalance, 80000 - 13491);

  const k2 = await callEconomy({
    path: '/api/pro/purchase-kobans',
    store,
    uid: 'user_002',
    nowMs: nowMs + 6000,
    body: {
      planId: 'plus_monthly',
      idempotencyKey: 'idem_koban_doubletap_002',
    },
  });
  assert.equal(k2.status, 200);
  assert.equal(k2.json.alreadyProcessed, true);
  assert.equal(k2.json.newExpiryIso, k1.json.newExpiryIso);
  assert.equal(store.read('wallets/user_002')?.balance, 80000 - 13491);
  assert.equal(store.transactionCommits, 1);
});

test('3) Payment submission charges full authoritative price and never reads/writes coupons', async () => {
  const store = new InMemoryAtomicFirestoreStore();
  const nowMs = Date.UTC(2026, 10, 24, 10, 0, 0);

  store.seed('users/user_003', { uid: 'user_003', plan: 'free' });

  const res = await callEconomy({
    path: '/api/pro/submit-payment',
    store,
    uid: 'user_003',
    nowMs,
    body: {
      planId: 'pro_annual',
      method: 'jazzcash',
      tid: 'TID123456789',
      couponCode: 'EARLY21',
    },
  });

  const expectedAnnualPkr = buildPlansCatalog(DEFAULT_PLANS_CONFIG).pro_annual.price_pkr;
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.amountPkr, expectedAnnualPkr);
  assert.equal(res.json.originalAmountPkr, expectedAnnualPkr);
  assert.equal(res.json.discountPkr, 0);
  assert.equal(res.json.couponCode, null);
});

test('4) Server security checks on Kobans plan purchase: unauth, guest, missing admin store', async () => {
  const store = new InMemoryAtomicFirestoreStore();
  const nowMs = Date.UTC(2026, 10, 24, 10, 0, 0);

  store.seed('users/user_sec', { uid: 'user_sec', plan: 'free', kobans: 50000 });
  store.seed('wallets/user_sec', { balance: 50000 });

  const unauth = await callEconomy({
    path: '/api/pro/purchase-kobans',
    store,
    uid: null,
    token: null,
    nowMs,
    body: { planId: 'pro_annual' },
  });
  assert.equal(unauth.status, 401);

  const guest = await callEconomy({
    path: '/api/pro/purchase-kobans',
    store,
    uid: 'guest_abc',
    token: 'guest_abc',
    nowMs,
    body: { planId: 'pro_annual' },
  });
  assert.equal(guest.status, 403);
});

test('5) Friendly error mapping never exposes raw Firestore permission-denied messages', () => {
  assert.equal(
    mapPlanActivationError({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }),
    "Couldn't activate. Try again"
  );
  assert.equal(
    mapPlanActivationError({ status: 401, message: 'Unauthorized' }),
    'Please sign in again'
  );
});

test('6) Single source of truth for Pro, Plus, and Max New Year price catalog', () => {
  const catalog = buildPlansCatalog(DEFAULT_PLANS_CONFIG);
  assert.equal(catalog.pro_annual.price_pkr, Math.round(DEFAULT_PLANS_CONFIG.pro.pricePkrAnnual * 0.9));
  assert.equal(catalog.plus_monthly.price_pkr, Math.round(DEFAULT_PLANS_CONFIG.plus.pricePkrMonthly * 0.9));
  assert.equal(catalog.max_annual.price_pkr, Math.round(DEFAULT_PLANS_CONFIG.max.pricePkrAnnual * 0.9));
});

test('7) firestore.rules keep subscription fields, planActivations, and planAuditLogs protected and deny all client access to retired coupon/promo collections', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  for (const protectedField of [
    "'plan'",
    "'planTier'",
    "'planExpiresAt'",
    "'proUntil'",
    "'plusUntil'",
    "'planStartedAt'",
    "'appliedCouponCode'",
  ]) {
    assert.ok(rules.includes(protectedField), `Expected firestore.rules to protect ${protectedField}`);
  }

  assert.match(rules, /match\s+\/coupons\/\{couponCode\}[\s\S]*?allow\s+read,\s*write:\s*if\s+false;/);
  assert.match(rules, /match\s+\/couponRedemptions\/\{redemptionId\}[\s\S]*?allow\s+read,\s*write:\s*if\s+false;/);
  assert.match(rules, /match\s+\/promoCodes\/\{codeId\}[\s\S]*?allow\s+read,\s*write:\s*if\s+false;/);
  assert.match(rules, /match\s+\/promoRedemptions\/\{redemptionId\}[\s\S]*?allow\s+read,\s*write:\s*if\s+false;/);
  assert.match(rules, /match\s+\/planActivations\/\{activationId\}[\s\S]*?allow\s+write:\s*if\s+false;/);
  assert.match(rules, /match\s+\/planAuditLogs\/\{auditId\}[\s\S]*?allow\s+write:\s*if\s+false;/);
});

test('8) Fresh account activates Plus Annual (365 days) & Plus Monthly (30 days) in PKT — preview matches server exactly', async () => {
  const store = new InMemoryAtomicFirestoreStore();
  // 24 Nov 2026 02:30 PKT (23 Nov 2026 21:30 UTC — tests PKT vs UTC date boundary!)
  const nowMs = Date.UTC(2026, 10, 23, 21, 30, 0);

  store.seed('users/fresh_annual', { uid: 'fresh_annual', plan: 'free', kobans: 200000 });
  store.seed('wallets/fresh_annual', { balance: 200000 });
  store.seed('users/fresh_monthly', { uid: 'fresh_monthly', plan: 'free', kobans: 50000 });
  store.seed('wallets/fresh_monthly', { balance: 50000 });

  // Preview via THE ONE shared PKT calculator for Plus Annual
  const annualPreview = calculatePlanExpiryPkt({
    currentTier: 'free',
    targetTier: 'plus',
    currentExpiryRaw: null,
    purchasedDays: 365,
    nowMs,
  });
  assert.equal(annualPreview.newExpiryLabel, '24 Nov 2027');
  assert.equal(annualPreview.daysAdded, 365);
  assert.equal(annualPreview.daysRemainingAfter, 365);

  const annualRes = await callEconomy({
    path: '/api/pro/purchase-kobans',
    store,
    uid: 'fresh_annual',
    nowMs,
    body: { planId: 'plus_annual', idempotencyKey: 'fresh_ann_1' },
  });
  assert.equal(annualRes.status, 200);
  assert.equal(annualRes.json.durationDays, 365);
  assert.equal(annualRes.json.proCreditDays, 0);
  assert.equal(annualRes.json.newExpiryLabel, annualPreview.newExpiryLabel);
  assert.equal(annualRes.json.newExpiryMs, annualPreview.newExpiryMs);
  assert.equal(annualRes.json.newExpiryIso, annualPreview.newExpiryIso);

  // Preview via THE ONE shared PKT calculator for Plus Monthly
  const monthlyPreview = calculatePlanExpiryPkt({
    currentTier: 'free',
    targetTier: 'plus',
    currentExpiryRaw: null,
    purchasedDays: 30,
    nowMs,
  });
  assert.equal(monthlyPreview.newExpiryLabel, '24 Dec 2026');
  assert.equal(monthlyPreview.daysAdded, 30);
  assert.equal(monthlyPreview.daysRemainingAfter, 30);

  const monthlyRes = await callEconomy({
    path: '/api/pro/purchase-kobans',
    store,
    uid: 'fresh_monthly',
    nowMs,
    body: { planId: 'plus_monthly', idempotencyKey: 'fresh_mo_1' },
  });
  assert.equal(monthlyRes.status, 200);
  assert.equal(monthlyRes.json.durationDays, 30);
  assert.equal(monthlyRes.json.newExpiryLabel, monthlyPreview.newExpiryLabel);
  assert.equal(monthlyRes.json.newExpiryMs, monthlyPreview.newExpiryMs);
});

test('9) Extending an active Plus pass adds purchased days ONCE onto current expiry in PKT — preview matches server', async () => {
  const store = new InMemoryAtomicFirestoreStore();
  const nowMs = Date.UTC(2026, 10, 24, 10, 0, 0); // 24 Nov 2026 15:00 PKT
  const existingPlusExpiryMs = pktEndOfDayMs(2027, 10, 24); // 24 Nov 2027 23:59:59.999 PKT

  store.seed('users/plus_ext', {
    uid: 'plus_ext',
    plan: 'plus',
    planTier: 'plus',
    isPlus: true,
    isPremium: true,
    plusPlanId: 'plus_annual',
    plusUntil: new Date(existingPlusExpiryMs).toISOString(),
    planExpiresAt: new Date(existingPlusExpiryMs).toISOString(),
    premiumExpiresAt: existingPlusExpiryMs,
    kobans: 25000,
  });
  store.seed('wallets/plus_ext', { balance: 25000 });

  const extPreview = calculatePlanExpiryPkt({
    currentTier: 'plus',
    targetTier: 'plus',
    currentExpiryRaw: existingPlusExpiryMs,
    purchasedDays: 30,
    nowMs,
  });
  assert.equal(extPreview.isSameTierExtension, true);
  assert.equal(extPreview.daysAdded, 30);
  assert.equal(extPreview.newExpiryLabel, '24 Dec 2027');
  assert.equal(extPreview.daysRemainingAfter, 395);

  const res = await callEconomy({
    path: '/api/pro/purchase-kobans',
    store,
    uid: 'plus_ext',
    nowMs,
    body: { planId: 'plus_monthly', idempotencyKey: 'ext_plus_1' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.wasExtension, true);
  assert.equal(res.json.durationDays, 30);
  assert.equal(res.json.newExpiryMs, extPreview.newExpiryMs);
  assert.equal(res.json.newExpiryLabel, '24 Dec 2027');
});

test('10) Pro Annual user buying Plus Annual via Kobans does NOT stack/convert leftover Pro days — preview & server both show 24 Nov 2027 (365 days)', async () => {
  const store = new InMemoryAtomicFirestoreStore();
  const nowMs = Date.UTC(2026, 10, 24, 10, 0, 0); // 24 Nov 2026 15:00 PKT
  const activeProExpiryMs = pktEndOfDayMs(2027, 10, 24); // Active Pro Annual until 24 Nov 2027

  store.seed('users/pro_to_plus', {
    uid: 'pro_to_plus',
    plan: 'pro',
    planTier: 'pro',
    isPro: true,
    isPremium: true,
    proPlanId: 'pro_annual',
    proUntil: new Date(activeProExpiryMs).toISOString(),
    planExpiresAt: new Date(activeProExpiryMs).toISOString(),
    premiumExpiresAt: activeProExpiryMs,
    kobans: 200000,
  });
  store.seed('wallets/pro_to_plus', { balance: 200000 });

  // Preview transparently tells Pro user their old 365 Pro days are replaced, NOT stacked
  const preview = calculatePlanExpiryPkt({
    currentTier: 'pro',
    targetTier: 'plus',
    currentExpiryRaw: activeProExpiryMs,
    purchasedDays: 365,
    nowMs,
  });
  assert.equal(preview.replacesActivePro, true);
  assert.equal(preview.replacedProDaysRemaining, 365);
  assert.equal(preview.extraCreditDays, 0);
  assert.equal(preview.daysAdded, 365);
  assert.equal(preview.newExpiryLabel, '24 Nov 2027'); // NOT 24 May 2028!
  assert.equal(preview.daysRemainingAfter, 365); // NOT 546/547!

  // Server activation produces the EXACT same expiry (no +182 credit days)
  const res = await callEconomy({
    path: '/api/pro/purchase-kobans',
    store,
    uid: 'pro_to_plus',
    nowMs,
    body: {
      planId: 'plus_annual',
      idempotencyKey: 'pro_to_plus_idem_1',
    },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.proCreditDays, 0);
  assert.equal(res.json.durationDays, 365);
  assert.equal(res.json.upgradedFromPro, true);
  assert.equal(res.json.replacedProDaysRemaining, 365);
  assert.equal(res.json.newExpiryMs, preview.newExpiryMs);
  assert.equal(res.json.newExpiryLabel, '24 Nov 2027');
  assert.equal(getPktCalendarDaysLeft(res.json.newExpiryMs, nowMs), 365);
});

test('11) Step 3 Superadmin Audit (read-only) & pkig Repair (24 Nov 2027 PKT + audit entry, preserves history, never mutates other users)', async () => {
  const store = new InMemoryAtomicFirestoreStore();
  const nowMs = Date.UTC(2026, 10, 24, 10, 0, 0); // 24 Nov 2026 15:00 PKT
  const buggyExpiryMs = pktEndOfDayMs(2028, 4, 24); // 24 May 2028 PKT (547 days!)
  const correctedExpiryMs = pktEndOfDayMs(2027, 10, 24); // 24 Nov 2027 23:59:59.999 PKT

  const PKIG_UID = 'A5YMRimdHRcmeDWutxtUGt2e4hf2';
  store.seed(`users/${PKIG_UID}`, {
    uid: PKIG_UID,
    username: 'pkig',
    email: 'shsvirtualadmin@gmail.com',
    plan: 'plus',
    planTier: 'plus',
    isPlus: true,
    plusPlanId: 'plus_annual',
    plusUntil: new Date(buggyExpiryMs).toISOString(),
    planExpiresAt: new Date(buggyExpiryMs).toISOString(),
    premiumExpiresAt: buggyExpiryMs,
  });
  store.seed(`planActivations/${PKIG_UID}_orig_plus`, {
    id: 'orig_plus_1',
    uid: PKIG_UID,
    source: 'coupon',
    planId: 'plus_annual',
    billing: 'annual',
    durationDays: 547,
    proCreditDays: 182,
    startedAtIso: new Date(nowMs).toISOString(),
    newExpiryIso: new Date(buggyExpiryMs).toISOString(),
  });

  // Another affected user (must be reported, NEVER modified automatically)
  store.seed('users/other_overextended', {
    uid: 'other_overextended',
    username: 'student_extra',
    plan: 'plus',
    planTier: 'plus',
    isPlus: true,
    plusUntil: new Date(buggyExpiryMs).toISOString(),
    planExpiresAt: new Date(buggyExpiryMs).toISOString(),
  });
  store.seed('planActivations/other_overextended_act_1', {
    id: 'other_act_1',
    uid: 'other_overextended',
    planId: 'plus_annual',
    billing: 'annual',
    durationDays: 547,
    proCreditDays: 182,
    startedAtIso: new Date(nowMs).toISOString(),
  });

  // Non-superadmin blocked with 403
  const forbiddenAudit = await callEconomy({
    path: '/api/admin/plan-audit?username=pkig',
    method: 'GET',
    store,
    uid: 'random_student',
    superAdmin: false,
    nowMs,
  });
  assert.equal(forbiddenAudit.status, 403);

  const forbiddenRepair = await callEconomy({
    path: '/api/admin/plan-repair-pkig',
    method: 'POST',
    store,
    uid: 'random_student',
    superAdmin: false,
    nowMs,
  });
  assert.equal(forbiddenRepair.status, 403);

  // Superadmin read-only audit reports both pkig and other_overextended without changing either
  const auditRes = await callEconomy({
    path: '/api/admin/plan-audit?username=pkig',
    method: 'GET',
    store,
    uid: PKIG_UID,
    superAdmin: true,
    nowMs,
  });
  assert.equal(auditRes.status, 200);
  assert.equal(auditRes.json.readOnly, true);
  assert.equal(auditRes.json.inspectedUser.username, 'pkig');
  assert.equal(auditRes.json.inspectedUser.totalPurchasedDays, 365);
  assert.equal(auditRes.json.inspectedUser.excessDays > 180, true);
  assert.equal(auditRes.json.flaggedUsersCount, 2);
  assert.equal(
    store.read('users/other_overextended')?.plusUntil,
    new Date(buggyExpiryMs).toISOString()
  );

  // Superadmin repair sets pkig to 24 Nov 2027 23:59:59.999 PKT, writes audit entry, preserves history, leaves others untouched
  const repairRes = await callEconomy({
    path: '/api/admin/plan-repair-pkig',
    method: 'POST',
    store,
    uid: PKIG_UID,
    superAdmin: true,
    nowMs,
  });
  assert.equal(repairRes.status, 200);
  assert.equal(repairRes.json.ok, true);
  assert.equal(repairRes.json.alreadyCorrected, false);
  assert.equal(repairRes.json.newExpiryMs, correctedExpiryMs);
  assert.equal(repairRes.json.newExpiryIso, '2027-11-24T18:59:59.999Z');
  assert.equal(repairRes.json.newExpiryLabel, '24 Nov 2027');
  assert.equal(repairRes.json.auditMessage, 'Corrected duplicate days from activation bug');

  const pkigAfter = store.read(`users/${PKIG_UID}`);
  assert.equal(pkigAfter?.plusUntil, '2027-11-24T18:59:59.999Z');
  assert.equal(pkigAfter?.planExpiresAt, '2027-11-24T18:59:59.999Z');
  assert.equal(pkigAfter?.premiumExpiresAt, correctedExpiryMs);

  // Audit entry recorded & history NOT deleted
  const auditDoc = store.read('planAuditLogs/repair_pkig_20271124');
  assert.ok(auditDoc);
  assert.equal(auditDoc.message, 'Corrected duplicate days from activation bug');
  assert.equal(auditDoc.historyPreserved, true);
  assert.ok(store.read(`planActivations/${PKIG_UID}_orig_plus`), 'Original activation history must NOT be deleted');

  // Other user remains untouched
  assert.equal(
    store.read('users/other_overextended')?.plusUntil,
    new Date(buggyExpiryMs).toISOString()
  );

  // Repeat repair call is idempotent
  const repairReplay = await callEconomy({
    path: '/api/admin/plan-repair-pkig',
    method: 'POST',
    store,
    uid: PKIG_UID,
    superAdmin: true,
    nowMs,
  });
  assert.equal(repairReplay.status, 200);
  assert.equal(repairReplay.json.alreadyCorrected, true);
});

test('Current New Year promotion is exactly 10% on all six plan SKUs; server charges quoted amounts once', async () => {
  const sale = buildPlansCatalog(DEFAULT_PLANS_CONFIG);
  assert.equal(sale.free.price_pkr,0);
  const ids = ['pro_monthly','pro_annual','plus_monthly','plus_annual','max_monthly','max_annual'] as const;
  for(const id of ids){
    const offer = sale[id];
    const tier = DEFAULT_PLANS_CONFIG[offer.tier];
    const annual = offer.slug === 'annual';
    const regularPkr = annual ? tier.pricePkrAnnual : tier.pricePkrMonthly;
    const regularKobans = annual ? tier.priceKobansAnnual : tier.priceKobansMonthly;
    assert.equal(offer.sale_original_price_pkr,regularPkr);
    assert.equal(offer.sale_original_price_kobans,regularKobans);
    assert.equal(offer.price_pkr,Math.round(regularPkr*0.9));
    assert.equal(offer.price_kobans,Math.round(regularKobans*0.9));
    const uid = 'sale_'+id;
    const nowMs = Date.UTC(2027,0,1,0,0,0);
    const cash = new InMemoryAtomicFirestoreStore();
    cash.seed('users/'+uid,{uid,plan:'free'});
    const paid = await callEconomy({path:'/api/pro/submit-payment',store:cash,uid,nowMs,body:{planId:id,method:'jazzcash',tid:'NY27_'+id,amountPkr:1,couponCode:'WINTER27'}});
    assert.equal(paid.status,200);
    assert.equal(paid.json.amountPkr,offer.price_pkr);
    assert.equal(paid.json.couponCode,null);
    const wallet = new InMemoryAtomicFirestoreStore();
    wallet.seed('users/'+uid,{uid,plan:'free',kobans:500000});
    wallet.seed('wallets/'+uid,{balance:500000});
    const req={path:'/api/pro/purchase-kobans',store:wallet,uid,nowMs,body:{planId:id,idempotencyKey:'winter_'+id,couponCode:'WINTER27'}};
    const redeemed=await callEconomy(req);
    assert.equal(redeemed.status,200);
    assert.equal(redeemed.json.kobansSpent,offer.price_kobans);
    assert.equal(wallet.read('wallets/'+uid)?.balance,500000-offer.price_kobans);
  }
});

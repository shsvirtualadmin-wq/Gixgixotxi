import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handleEconomyApiRequest } from '../../functions/api/economy/[[path]]';
import type {
  FirestoreStoreAdapter,
  FirestoreTransactionContext,
} from '../../functions/_utils/firestoreRestAdmin';
import {
  DEFAULT_PLANS_CONFIG,
  pktEndOfDayMs,
  type PaidPlanId,
} from '../lib/planTier';
import {
  resolveUnifiedPlanStatus,
  evaluatePlanPurchaseEligibility,
  getPlanById,
} from '../config/plans';
import { computeCouponDiscount, resolveCheckoutItemPricing } from '../utils/couponEngine';
import { email08CouponPass } from '../lib/emails';

/**
 * Atomic in-memory FirestoreStoreAdapter mirroring production Firestore rules:
 * non-admin calls to listCollection('coupons') throw PERMISSION_DENIED to guarantee
 * non-admin coupon checkout works strictly via direct document lookups.
 */
class InMemoryCouponStore implements FirestoreStoreAdapter {
  docs = new Map<string, Record<string, any>>();
  transactionCommits = 0;
  transactionRollbacks = 0;
  blockCouponsCollectionList = false;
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
    if (this.blockCouponsCollectionList && collectionPath === 'coupons') {
      throw new Error('PERMISSION_DENIED: non-admin cannot list coupons');
    }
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

      if (ops.length === 0) return result;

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

const FIXED_NOW_MS = Date.UTC(2026, 10, 24, 10, 0, 0); // 24 Nov 2026 15:00 PKT

function makeVerifier(
  uid: string | null,
  options?: { email?: string; admin?: boolean; superAdmin?: boolean }
) {
  return async (authHeader: string | null | undefined) => {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || !uid) return null;
    return {
      uid,
      email: options?.email || `${uid}@student.boardly.cfd`,
      emailVerified: true,
      name: 'Student Tester',
      admin: options?.admin === true || options?.superAdmin === true,
      superAdmin: options?.superAdmin === true,
      isSuperAdmin: options?.superAdmin === true,
    };
  };
}

async function callEconomy(params: {
  path: string;
  store: InMemoryCouponStore;
  uid?: string;
  email?: string;
  admin?: boolean;
  superAdmin?: boolean;
  method?: string;
  body?: Record<string, any>;
  nowMs?: number;
}) {
  const method = params.method || 'POST';
  const req = new Request(`https://boardly.cfd${params.path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer test-token',
    },
    ...(method === 'POST' ? { body: JSON.stringify(params.body ?? {}) } : {}),
  });

  const res = await handleEconomyApiRequest({
    request: req,
    env: {},
    storeOverride: params.store,
    tokenVerifierOverride: makeVerifier(params.uid ?? 'student_1', {
      email: params.email,
      admin: params.admin,
      superAdmin: params.superAdmin,
    }),
    nowMsOverride: params.nowMs ?? FIXED_NOW_MS,
  });

  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, json };
}

test('1) 100% pct coupon activates ALL 6 paid plans (Pro/Plus/Max × Monthly/Annual) for non-admin accounts', async () => {
  const plans: Array<{
    planId: PaidPlanId;
    tier: 'pro' | 'plus' | 'max';
    billing: 'monthly' | 'annual';
    expectedExpiryMs: number;
  }> = [
    { planId: 'pro_monthly', tier: 'pro', billing: 'monthly', expectedExpiryMs: pktEndOfDayMs(2026, 11, 24) },
    { planId: 'pro_annual', tier: 'pro', billing: 'annual', expectedExpiryMs: pktEndOfDayMs(2027, 10, 24) },
    { planId: 'plus_monthly', tier: 'plus', billing: 'monthly', expectedExpiryMs: pktEndOfDayMs(2026, 11, 24) },
    { planId: 'plus_annual', tier: 'plus', billing: 'annual', expectedExpiryMs: pktEndOfDayMs(2027, 10, 24) },
    { planId: 'max_monthly', tier: 'max', billing: 'monthly', expectedExpiryMs: pktEndOfDayMs(2026, 11, 24) },
    { planId: 'max_annual', tier: 'max', billing: 'annual', expectedExpiryMs: pktEndOfDayMs(2027, 10, 24) },
  ];

  const store = new InMemoryCouponStore();
  store.blockCouponsCollectionList = true;
  store.seed('config/plans', DEFAULT_PLANS_CONFIG);
  store.seed('coupons/FREE100ALL', {
    code: 'FREE100ALL',
    type: 'pct',
    value: 100,
    appliesTo: 'any',
    maxRedemptions: 50,
    redeemedCount: 0,
    expiresAt: null,
    active: true,
    createdAt: FIXED_NOW_MS - 60_000,
    createdBy: 'admin_uid',
  });

  for (let i = 0; i < plans.length; i++) {
    const p = plans[i];
    const uid = `student_${p.planId}`;
    store.seed(`users/${uid}`, {
      uid,
      displayName: `Student ${i}`,
      email: `${uid}@boardly.cfd`,
      role: 'student',
      plan: 'free',
      isPro: false,
      isPlus: false,
      isMax: false,
    });
    store.seed(`publicProfiles/${uid}`, {
      uid,
      displayName: `Student ${i}`,
      plan: 'free',
    });

    const expectedPlan = getPlanById(p.planId, DEFAULT_PLANS_CONFIG);

    // Step A: Validate coupon via API as non-admin (listCollection('coupons') blocked)
    const valRes = await callEconomy({
      path: '/api/coupons/validate',
      store,
      uid,
      body: { code: 'free100all', planId: p.planId, billing: p.billing },
    });
    assert.equal(valRes.status, 200, `validate failed for ${p.planId}: ${JSON.stringify(valRes.json)}`);
    assert.equal(valRes.json.valid, true);
    assert.equal(valRes.json.finalPkr, 0);
    assert.equal(valRes.json.finalKobans, 0);
    assert.equal(valRes.json.isFreeActivation, true);

    // Step B: Activate via POST /api/plan/activate
    const res = await callEconomy({
      path: '/api/plan/activate',
      store,
      uid,
      body: {
        planId: p.planId,
        billing: p.billing,
        couponCode: ' free100all ',
        idempotencyKey: `idem_${p.planId}`,
      },
    });

    assert.equal(res.status, 200, `activate failed for ${p.planId}: ${JSON.stringify(res.json)}`);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.activated, true);
    assert.equal(res.json.planId, p.planId);
    assert.equal(res.json.planTier, p.tier);
    assert.equal(res.json.billing, p.billing);
    assert.equal(res.json.originalPkr, expectedPlan.price_pkr);
    assert.equal(res.json.discountPkr, expectedPlan.price_pkr);
    assert.equal(res.json.finalPkr, 0);
    assert.equal(res.json.finalKobans, 0);
    assert.equal(res.json.newExpiryMs, p.expectedExpiryMs);

    // Check users/{uid}
    const userDoc = store.read(`users/${uid}`);
    assert.ok(userDoc);
    assert.equal(userDoc.plan, p.tier);
    assert.equal(userDoc.planTier, p.tier);
    assert.equal(userDoc.planId, p.planId);
    assert.equal(userDoc.billingCycle, p.billing);
    assert.equal(userDoc.isPremium, true);
    assert.equal(userDoc.isPro, p.tier === 'pro');
    assert.equal(userDoc.isPlus, p.tier === 'plus');
    assert.equal(userDoc.isMax, p.tier === 'max');
    assert.equal(userDoc.premiumExpiresAt, p.expectedExpiryMs);
    if (p.tier === 'max') {
      assert.equal(userDoc.maxPlanId, p.planId);
      assert.equal(userDoc.maxUntil, new Date(p.expectedExpiryMs).toISOString());
    }

    // Check publicProfiles/{uid} mirrored atomically
    const pubDoc = store.read(`publicProfiles/${uid}`);
    assert.ok(pubDoc);
    assert.equal(pubDoc.plan, p.tier);
    assert.equal(pubDoc.planTier, p.tier);
    assert.equal(pubDoc.isMax, p.tier === 'max');
    assert.equal(pubDoc.isPlus, p.tier === 'plus');
    assert.equal(pubDoc.isPro, p.tier === 'pro');
    assert.equal(pubDoc.isPremium, true);

    // Check redemption & activation docs
    const redemptionDoc = store.read(`coupons/FREE100ALL/redemptions/${uid}`);
    assert.ok(redemptionDoc);
    assert.equal(redemptionDoc.planId, p.planId);
    assert.equal(redemptionDoc.finalPkr, 0);

    const activationDoc = store.read(`planActivations/${uid}_idem_${p.planId}`);
    assert.ok(activationDoc);
    assert.equal(activationDoc.planId, p.planId);
    assert.equal(activationDoc.planTier, p.tier);
    assert.equal(activationDoc.finalPkr, 0);
  }

  const couponAfter = store.read('coupons/FREE100ALL');
  assert.equal(couponAfter?.redeemedCount, 6);
});

test('2) 100%-covering flat PKR coupon sets finalKobans=0 and activates Max Monthly cleanly', async () => {
  const maxPricing = resolveCheckoutItemPricing('max_monthly', DEFAULT_PLANS_CONFIG);
  const breakdown = computeCouponDiscount({
    coupon: {
      code: 'FLATMAX',
      type: 'flat',
      value: maxPricing.basePkr,
      appliesTo: 'max',
      maxRedemptions: 5,
      redeemedCount: 0,
      expiresAt: null,
      active: true,
      createdAt: FIXED_NOW_MS - 1000,
      createdBy: 'admin_uid',
    },
    itemKey: 'max_monthly',
    basePkr: maxPricing.basePkr,
    baseKobans: maxPricing.baseKobans + 50, // even if Koban price slightly exceeds basePkr * kobansPerPkr
    kobansPerPkr: maxPricing.kobansPerPkr,
  });
  assert.equal(breakdown.finalPkr, 0);
  assert.equal(breakdown.finalKobans, 0);
  assert.equal(breakdown.isFreeActivation, true);

  const store = new InMemoryCouponStore();
  store.seed('config/plans', DEFAULT_PLANS_CONFIG);
  store.seed('users/student_flat', {
    uid: 'student_flat',
    role: 'student',
    plan: 'free',
  });
  store.seed('coupons/FLATMAX', {
    code: 'FLATMAX',
    type: 'flat',
    value: maxPricing.basePkr,
    appliesTo: 'max',
    maxRedemptions: 5,
    redeemedCount: 0,
    expiresAt: null,
    active: true,
    createdAt: FIXED_NOW_MS - 1000,
    createdBy: 'admin_uid',
  });

  const res = await callEconomy({
    path: '/api/plan/activate',
    store,
    uid: 'student_flat',
    body: {
      planId: 'max_monthly',
      billing: 'monthly',
      couponCode: 'FLATMAX',
      idempotencyKey: 'idem_flat_max',
    },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.planTier, 'max');
  assert.equal(res.json.finalPkr, 0);
  assert.equal(res.json.finalKobans, 0);
  assert.equal(store.read('users/student_flat')?.isMax, true);
});

test('3) Server enforces authoritative pricing & blocks tampering, duplicate use, expiry, inactive, quota, wrong plan, and invalid billing cycle', async () => {
  const store = new InMemoryCouponStore();
  store.seed('config/plans', DEFAULT_PLANS_CONFIG);
  store.seed('users/student_sec', {
    uid: 'student_sec',
    role: 'student',
    plan: 'free',
    kobans: 50000,
  });
  store.seed('coupons/SAVE25', {
    code: 'SAVE25',
    type: 'pct',
    value: 25,
    appliesTo: 'any',
    maxRedemptions: 10,
    redeemedCount: 0,
    expiresAt: null,
    active: true,
    createdAt: FIXED_NOW_MS - 1000,
    createdBy: 'admin_uid',
  });
  store.seed('coupons/EXPIRED100', {
    code: 'EXPIRED100',
    type: 'pct',
    value: 100,
    appliesTo: 'any',
    maxRedemptions: 10,
    redeemedCount: 0,
    expiresAt: FIXED_NOW_MS - 10_000,
    active: true,
    createdAt: FIXED_NOW_MS - 100_000,
    createdBy: 'admin_uid',
  });
  store.seed('coupons/PAUSED100', {
    code: 'PAUSED100',
    type: 'pct',
    value: 100,
    appliesTo: 'any',
    maxRedemptions: 10,
    redeemedCount: 0,
    expiresAt: null,
    active: false,
    createdAt: FIXED_NOW_MS - 100_000,
    createdBy: 'admin_uid',
  });
  store.seed('coupons/SOLDOUT100', {
    code: 'SOLDOUT100',
    type: 'pct',
    value: 100,
    appliesTo: 'any',
    maxRedemptions: 1,
    redeemedCount: 1,
    expiresAt: null,
    active: true,
    createdAt: FIXED_NOW_MS - 100_000,
    createdBy: 'admin_uid',
  });
  store.seed('coupons/PLUSONLY100', {
    code: 'PLUSONLY100',
    type: 'pct',
    value: 100,
    appliesTo: 'plus',
    maxRedemptions: 10,
    redeemedCount: 0,
    expiresAt: null,
    active: true,
    createdAt: FIXED_NOW_MS - 100_000,
    createdBy: 'admin_uid',
  });
  store.seed('coupons/ONCE100', {
    code: 'ONCE100',
    type: 'pct',
    value: 100,
    appliesTo: 'any',
    maxRedemptions: 10,
    redeemedCount: 0,
    expiresAt: null,
    active: true,
    createdAt: FIXED_NOW_MS - 100_000,
    createdBy: 'admin_uid',
  });

  // Tampered client payload claiming finalPkr=0 with 25% coupon must fail on /api/plan/activate
  const tamperedRes = await callEconomy({
    path: '/api/plan/activate',
    store,
    uid: 'student_sec',
    body: {
      planId: 'max_monthly',
      billing: 'monthly',
      couponCode: 'SAVE25',
      finalPkr: 0,
      finalKobans: 0,
      discountPkr: 999999,
      idempotencyKey: 'idem_tamper_1',
    },
  });
  assert.equal(tamperedRes.status, 400);
  assert.equal(tamperedRes.json.code, 'PAYMENT_REQUIRED');
  assert.equal(store.read('users/student_sec')?.plan, 'free');

  // Expired coupon
  const expRes = await callEconomy({
    path: '/api/plan/activate',
    store,
    uid: 'student_sec',
    body: { planId: 'pro_monthly', couponCode: 'EXPIRED100', idempotencyKey: 'idem_exp' },
  });
  assert.equal(expRes.status, 400);
  assert.equal(expRes.json.code, 'EXPIRED');

  // Inactive coupon
  const inactiveRes = await callEconomy({
    path: '/api/plan/activate',
    store,
    uid: 'student_sec',
    body: { planId: 'pro_monthly', couponCode: 'PAUSED100', idempotencyKey: 'idem_paused' },
  });
  assert.equal(inactiveRes.status, 400);
  assert.equal(inactiveRes.json.code, 'INVALID_COUPON');

  // Sold out coupon
  const soldOutRes = await callEconomy({
    path: '/api/plan/activate',
    store,
    uid: 'student_sec',
    body: { planId: 'pro_monthly', couponCode: 'SOLDOUT100', idempotencyKey: 'idem_soldout' },
  });
  assert.equal(soldOutRes.status, 409);
  assert.equal(soldOutRes.json.code, 'FULLY_CLAIMED');

  // Wrong plan (plus-only coupon on max_monthly)
  const wrongPlanRes = await callEconomy({
    path: '/api/plan/activate',
    store,
    uid: 'student_sec',
    body: { planId: 'max_monthly', couponCode: 'PLUSONLY100', idempotencyKey: 'idem_wrong' },
  });
  assert.equal(wrongPlanRes.status, 400);
  assert.equal(wrongPlanRes.json.code, 'WRONG_ITEM');

  // Invalid billing cycle / plan rejected consistently on all 3 endpoints
  for (const endpoint of ['/api/plan/activate', '/api/pro/purchase-kobans', '/api/pro/submit-payment']) {
    const badRes = await callEconomy({
      path: endpoint,
      store,
      uid: 'student_sec',
      body: {
        planId: 'max_quarterly',
        billing: 'quarterly',
        couponCode: 'ONCE100',
        transactionId: 'TID123456',
      },
    });
    assert.equal(badRes.status, 400, `Expected 400 on ${endpoint}`);
    assert.equal(badRes.json.error, 'Invalid plan or billing cycle.');
  }

  // First redemption succeeds
  const firstRes = await callEconomy({
    path: '/api/plan/activate',
    store,
    uid: 'student_sec',
    body: { planId: 'pro_monthly', couponCode: 'ONCE100', idempotencyKey: 'idem_once_1' },
  });
  assert.equal(firstRes.status, 200);
  assert.equal(store.read('coupons/ONCE100')?.redeemedCount, 1);

  // Idempotency replay returns 200 without double-counting
  const replayRes = await callEconomy({
    path: '/api/plan/activate',
    store,
    uid: 'student_sec',
    body: { planId: 'pro_monthly', couponCode: 'ONCE100', idempotencyKey: 'idem_once_1' },
  });
  assert.equal(replayRes.status, 200);
  assert.equal(replayRes.json.idempotentReplay, true);
  assert.equal(store.read('coupons/ONCE100')?.redeemedCount, 1);

  // Second redemption by same user with a new idempotency key fails with 409 ALREADY_USED
  const dupRes = await callEconomy({
    path: '/api/plan/activate',
    store,
    uid: 'student_sec',
    body: { planId: 'pro_monthly', couponCode: 'ONCE100', idempotencyKey: 'idem_once_2' },
  });
  assert.equal(dupRes.status, 409);
  assert.equal(dupRes.json.code, 'ALREADY_USED');
  assert.equal(store.read('coupons/ONCE100')?.redeemedCount, 1);
});

test('4) Partial coupons (pct, flat, kob) work on Kobans & manual PKR checkout for Pro/Plus/Max, ignoring tampered client amounts', async () => {
  const store = new InMemoryCouponStore();
  store.seed('config/plans', DEFAULT_PLANS_CONFIG);
  store.seed('users/student_kob_max', {
    uid: 'student_kob_max',
    role: 'student',
    plan: 'free',
    kobans: 100_000,
  });
  store.seed('users/student_kob_bonus', {
    uid: 'student_kob_bonus',
    role: 'student',
    plan: 'free',
    kobans: 100_000,
  });
  store.seed('users/student_pkr_max', {
    uid: 'student_pkr_max',
    role: 'student',
    plan: 'free',
    email: 'buyer@boardly.cfd',
  });
  store.seed('coupons/OFF25', {
    code: 'OFF25',
    type: 'pct',
    value: 25,
    appliesTo: 'any',
    maxRedemptions: 50,
    redeemedCount: 0,
    expiresAt: null,
    active: true,
    createdAt: FIXED_NOW_MS - 1000,
    createdBy: 'admin_uid',
  });
  store.seed('coupons/BONUS250', {
    code: 'BONUS250',
    type: 'kob',
    value: 250,
    appliesTo: 'any',
    maxRedemptions: 50,
    redeemedCount: 0,
    expiresAt: null,
    active: true,
    createdAt: FIXED_NOW_MS - 1000,
    createdBy: 'admin_uid',
  });
  store.seed('coupons/FREE100', {
    code: 'FREE100',
    type: 'pct',
    value: 100,
    appliesTo: 'any',
    maxRedemptions: 50,
    redeemedCount: 0,
    expiresAt: null,
    active: true,
    createdAt: FIXED_NOW_MS - 1000,
    createdBy: 'admin_uid',
  });

  // A) Max Monthly purchased with Kobans + 25% coupon (tampered amount=1 ignored)
  const maxPricing25 = resolveCheckoutItemPricing('max_monthly', DEFAULT_PLANS_CONFIG);
  const expectedBreakdown25 = computeCouponDiscount({
    coupon: {
      code: 'OFF25',
      type: 'pct',
      value: 25,
      appliesTo: 'any',
      maxRedemptions: 50,
      redeemedCount: 0,
      expiresAt: null,
      active: true,
      createdAt: FIXED_NOW_MS - 1000,
      createdBy: 'admin_uid',
    },
    itemKey: 'max_monthly',
    basePkr: maxPricing25.basePkr,
    baseKobans: maxPricing25.baseKobans,
    kobansPerPkr: maxPricing25.kobansPerPkr,
  });
  const expectedDiscountedKobans = expectedBreakdown25.finalKobans;
  const kobRes = await callEconomy({
    path: '/api/pro/purchase-kobans',
    store,
    uid: 'student_kob_max',
    body: {
      planId: 'max_monthly',
      billing: 'monthly',
      couponCode: 'OFF25',
      finalKobans: 1, // tampered
      amount: 1, // tampered
      idempotencyKey: 'idem_kob_max_25',
    },
  });
  assert.equal(kobRes.status, 200, JSON.stringify(kobRes.json));
  assert.equal(kobRes.json.planId, 'max_monthly');
  assert.equal(kobRes.json.planTier, 'max');
  assert.equal(kobRes.json.kobansSpent, expectedDiscountedKobans);
  assert.equal(kobRes.json.newBalance, 100_000 - expectedDiscountedKobans);
  assert.equal(store.read('users/student_kob_max')?.isMax, true);
  assert.equal(store.read('publicProfiles/student_kob_max')?.isMax, true);
  assert.equal(store.read('coupons/OFF25')?.redeemedCount, 1);

  // B) Plus Annual purchased with Kobans + +250 bonus Kobans coupon
  const plusAnnual = getPlanById('plus_annual', DEFAULT_PLANS_CONFIG);
  const bonusRes = await callEconomy({
    path: '/api/pro/purchase-kobans',
    store,
    uid: 'student_kob_bonus',
    body: {
      planId: 'plus_annual',
      billing: 'annual',
      couponCode: 'BONUS250',
      idempotencyKey: 'idem_kob_bonus_plus',
    },
  });
  assert.equal(bonusRes.status, 200, JSON.stringify(bonusRes.json));
  assert.equal(bonusRes.json.planTier, 'plus');
  assert.equal(bonusRes.json.bonusKobans, 250);
  assert.equal(bonusRes.json.newBalance, 100_000 - plusAnnual.price_kobans + 250);
  assert.equal(store.read('coupons/BONUS250')?.redeemedCount, 1);

  // C) Max Annual manual PKR payment with 25% coupon (tampered amount_pkr=1 ignored)
  const maxAnnual = getPlanById('max_annual', DEFAULT_PLANS_CONFIG);
  const expectedDiscountPkr = Math.round((maxAnnual.price_pkr * 25) / 100);
  const expectedFinalPkr = maxAnnual.price_pkr - expectedDiscountPkr;
  const pkrRes = await callEconomy({
    path: '/api/pro/submit-payment',
    store,
    uid: 'student_pkr_max',
    email: 'buyer@boardly.cfd',
    body: {
      planId: 'max_annual',
      billing: 'annual',
      paymentMethod: 'jazzcash',
      transactionId: 'JC99887766',
      senderNumber: '03001234567',
      couponCode: 'OFF25',
      amount: 1, // tampered
      amount_pkr: 1, // tampered
    },
  });
  assert.equal(pkrRes.status, 200, JSON.stringify(pkrRes.json));
  assert.equal(pkrRes.json.amountPkr, expectedFinalPkr);
  assert.equal(pkrRes.json.discountPkr, expectedDiscountPkr);
  assert.equal(pkrRes.json.originalAmountPkr, maxAnnual.price_pkr);
  assert.equal(store.read('coupons/OFF25')?.redeemedCount, 2);
  const savedPayment = store.read(`paymentRequests/${pkrRes.json.requestId}`);
  assert.ok(savedPayment);
  assert.equal(savedPayment.planId, 'max_annual');
  assert.equal(savedPayment.requestType, 'max_pass');
  assert.equal(savedPayment.amount_pkr, expectedFinalPkr);

  // D) 100%-off coupon submitted to manual PKR endpoint must be rejected with FREE_ACTIVATION_REQUIRED
  const freeOnPkrRes = await callEconomy({
    path: '/api/pro/submit-payment',
    store,
    uid: 'student_pkr_max',
    body: {
      planId: 'pro_monthly',
      paymentMethod: 'easypaisa',
      transactionId: 'EP55443322',
      couponCode: 'FREE100',
    },
  });
  assert.equal(freeOnPkrRes.status, 400);
  assert.equal(freeOnPkrRes.json.code, 'FREE_ACTIVATION_REQUIRED');
});

test('5) Tier upgrades & renewals work while downgrades and admin self-purchase are properly guarded', async () => {
  const store = new InMemoryCouponStore();
  store.seed('config/plans', DEFAULT_PLANS_CONFIG);
  const futureExpiry = FIXED_NOW_MS + 10 * 86_400_000;

  // Non-admin with active Pro can upgrade to Max
  store.seed('users/student_pro', {
    uid: 'student_pro',
    role: 'student',
    plan: 'pro',
    isPro: true,
    proUntil: futureExpiry,
  });
  store.seed('coupons/UPG100', {
    code: 'UPG100',
    type: 'pct',
    value: 100,
    appliesTo: 'any',
    maxRedemptions: 50,
    redeemedCount: 0,
    expiresAt: null,
    active: true,
    createdAt: FIXED_NOW_MS - 1000,
    createdBy: 'admin_uid',
  });
  store.seed('coupons/RENEW100', {
    code: 'RENEW100',
    type: 'pct',
    value: 100,
    appliesTo: 'any',
    maxRedemptions: 50,
    redeemedCount: 0,
    expiresAt: null,
    active: true,
    createdAt: FIXED_NOW_MS - 1000,
    createdBy: 'admin_uid',
  });

  const upgRes = await callEconomy({
    path: '/api/plan/activate',
    store,
    uid: 'student_pro',
    body: { planId: 'max_monthly', couponCode: 'UPG100', idempotencyKey: 'idem_upg_max' },
  });
  assert.equal(upgRes.status, 200);
  assert.equal(upgRes.json.planTier, 'max');
  assert.equal(store.read('users/student_pro')?.isMax, true);

  // Now that student_pro has Max, trying to buy Pro or Plus must be blocked with 409 MAX_ALREADY_INCLUDES_LOWER
  for (const lowerPlan of ['pro_monthly', 'plus_monthly']) {
    const downRes = await callEconomy({
      path: '/api/plan/activate',
      store,
      uid: 'student_pro',
      body: { planId: lowerPlan, couponCode: 'RENEW100', idempotencyKey: `idem_down_${lowerPlan}` },
    });
    assert.equal(downRes.status, 409);
    assert.equal(downRes.json.code, 'MAX_ALREADY_INCLUDES_LOWER');
  }

  // Same-tier renewal on Max succeeds
  const renewRes = await callEconomy({
    path: '/api/plan/activate',
    store,
    uid: 'student_pro',
    body: { planId: 'max_monthly', couponCode: 'RENEW100', idempotencyKey: 'idem_renew_max' },
  });
  assert.equal(renewRes.status, 200);
  assert.equal(renewRes.json.planTier, 'max');
  assert.equal(renewRes.json.wasExtension, true);

  // Admin account: UI eligibility blocks purchasing any plan (already has Boardly Max access),
  // and backend blocks lower tiers (Pro/Plus) with 409 MAX_ALREADY_INCLUDES_LOWER.
  store.seed('users/admin_user', {
    uid: 'admin_user',
    role: 'admin',
    isAdmin: true,
    plan: 'max',
  });
  const adminStatus = resolveUnifiedPlanStatus({
    uid: 'admin_user',
    role: 'admin',
    isSuperAdmin: true,
    plansConfig: DEFAULT_PLANS_CONFIG,
    nowMs: FIXED_NOW_MS,
  });
  assert.equal(evaluatePlanPurchaseEligibility(adminStatus, 'pro_monthly').allowed, false);
  assert.equal(evaluatePlanPurchaseEligibility(adminStatus, 'plus_monthly').allowed, false);
  assert.equal(evaluatePlanPurchaseEligibility(adminStatus, 'max_monthly').allowed, false);

  const adminProRes = await callEconomy({
    path: '/api/plan/activate',
    store,
    uid: 'admin_user',
    admin: true,
    body: { planId: 'pro_monthly', couponCode: 'UPG100', idempotencyKey: 'idem_admin_pro' },
  });
  assert.equal(adminProRes.status, 409);
  assert.equal(adminProRes.json.code, 'MAX_ALREADY_INCLUDES_LOWER');
});

test('6) 08_coupon_pass email renders Pro/Plus/Max correctly and prevents duplicate client+server dispatch', () => {
  for (const tier of ['pro', 'plus', 'max'] as const) {
    const mail = email08CouponPass({
      plan: tier,
      planId: `${tier}_annual`,
      billingCycle: 'annual',
      couponCode: 'launch100',
      studentName: 'Hamza',
      studentEmail: 'hamza@student.boardly.cfd',
      validUntil: '24 Nov 2027',
      plansConfig: DEFAULT_PLANS_CONFIG,
    });
    const label = tier === 'max' ? 'Boardly Max' : tier === 'plus' ? 'Boardly Plus' : 'Boardly Pro';
    assert.ok(mail.subject.includes(label), `Subject missing ${label}: ${mail.subject}`);
    assert.ok(mail.html.includes('LAUNCH100'), 'HTML missing normalized coupon code');
    assert.ok(mail.html.includes('PKR 0 (100% off)'), 'HTML missing PKR 0 (100% off)');
    assert.ok(mail.html.includes('Annual pass (100% off coupon)'), 'HTML missing Annual pass label');
  }

  // Static guard: Express router exposes emailDispatchedByServer and client honors it to prevent duplicate buyer emails
  const serverRouterSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/server/cloudflarePostsAndAuthRouter.ts'),
    'utf8'
  );
  const serviceSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/proSubscriptionService.ts'),
    'utf8'
  );
  assert.ok(
    serverRouterSrc.includes('emailDispatchedByServer'),
    'Server handlePlanActivate must return emailDispatchedByServer'
  );
  assert.ok(
    serviceSrc.includes('!data.emailDispatchedByServer'),
    'Client redeemProCoupon must skip duplicate /api/send-email when server already sent buyer email'
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_PLANS_CONFIG,
  PLUS_ALREADY_INCLUDES_PRO_MSG,
  planRank,
  normalizePlanTier,
  getPlan,
  hasAtLeast,
  isPaid,
  plusAndAbove,
  isPlus,
  isProOnly,
  computeAnnualPrice,
  computeProToPlusCreditDays,
  resolveEffectiveCrewPlan,
  getEffectiveUserPlan,
  getDailyAiCreditsForPlan,
  normalizePlansConfig,
  getPlanTierFromPlanId,
  getBillingFromPlanId,
} from '../lib/planTier';
import {
  buildPlansCatalog,
  getPlanById,
  resolveUnifiedPlanStatus,
} from '../config/plans';
import {
  getDailyCreditsLimit,
  isDepthAllowedForPlan,
  FREE_AI_CREDITS_PER_DAY,
  PRO_AI_CREDITS_PER_DAY,
  PLUS_AI_CREDITS_PER_DAY,
} from '../utils/aiMentorsLogic';
import {
  handleEconomyApiRequest,
} from '../../functions/api/economy/[[path]]';
import { handlePlusBadgeRequest } from '../../functions/api/plus-badge';
import {
  getSharedLocalD1Database,
  type FirestoreStoreAdapter,
  type FirestoreTransactionContext,
} from '../../functions/_utils/firestoreRestAdmin';
import { DEFAULT_PLUS_BADGE_SETTINGS } from '../lib/plusBadgeDesigns';

const NOW = Date.parse('2026-11-19T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const FUTURE_15D = new Date(NOW + 15 * DAY_MS).toISOString();
const FUTURE_30D = new Date(NOW + 30 * DAY_MS).toISOString();
const PAST_5D = new Date(NOW - 5 * DAY_MS).toISOString();

test('1. Plan hierarchy & shared helper functions (free < pro < plus < max, superadmin highest)', () => {
  assert.equal(planRank('free'), 0);
  assert.equal(planRank('pro'), 1);
  assert.equal(planRank('plus'), 2);
  assert.equal(planRank('max'), 3);
  assert.ok(planRank('free') < planRank('pro'));
  assert.ok(planRank('pro') < planRank('plus'));
  assert.ok(planRank('plus') < planRank('max'));

  assert.equal(normalizePlanTier('max_annual'), 'max');
  assert.equal(normalizePlanTier('plus_annual'), 'plus');
  assert.equal(normalizePlanTier('pro_monthly'), 'pro');
  assert.equal(normalizePlanTier('premium'), 'pro');
  assert.equal(normalizePlanTier('free'), 'free');
  assert.equal(normalizePlanTier(null), 'free');

  const freeUser = { plan: 'free' };
  const proUser = { plan: 'pro', isPremium: true, planExpiresAt: FUTURE_15D };
  const plusUser = { plan: 'plus', isPlus: true, plusUntil: FUTURE_30D };
  const maxUser = { plan: 'max', isMax: true, maxUntil: FUTURE_30D };
  const superAdmin = { role: 'super_admin', plan: 'free' };

  assert.equal(getPlan(freeUser, NOW), 'free');
  assert.equal(getPlan(proUser, NOW), 'pro');
  assert.equal(getPlan(plusUser, NOW), 'plus');
  assert.equal(getPlan(maxUser, NOW), 'max');
  assert.equal(getPlan(superAdmin, NOW), 'max');

  assert.equal(hasAtLeast(freeUser, 'pro', NOW), false);
  assert.equal(hasAtLeast(proUser, 'pro', NOW), true);
  assert.equal(hasAtLeast(proUser, 'plus', NOW), false);
  assert.equal(hasAtLeast(plusUser, 'pro', NOW), true);
  assert.equal(hasAtLeast(plusUser, 'plus', NOW), true);
  assert.equal(hasAtLeast(plusUser, 'max', NOW), false);
  assert.equal(hasAtLeast(maxUser, 'plus', NOW), true);
  assert.equal(hasAtLeast(maxUser, 'max', NOW), true);
  assert.equal(hasAtLeast(superAdmin, 'max', NOW), true);

  assert.equal(isPaid(freeUser, NOW), false);
  assert.equal(isPaid(proUser, NOW), true);
  assert.equal(isPaid(plusUser, NOW), true);
  assert.equal(isPaid(maxUser, NOW), true);
  assert.equal(plusAndAbove(proUser, NOW), false);
  assert.equal(plusAndAbove(plusUser, NOW), true);
  assert.equal(plusAndAbove(maxUser, NOW), true);
  assert.equal(isPlus(plusUser, NOW), true);
  assert.equal(isPlus(maxUser, NOW), true);
  assert.equal(isProOnly(proUser, NOW), true);
  assert.equal(isProOnly(plusUser, NOW), false);
  assert.equal(isProOnly(maxUser, NOW), false);
});

test('2. Expiry behavior: expired Pro -> Free; expired Plus -> directly Free (NEVER falls back to Pro)', () => {
  const expiredPro = { plan: 'pro', isPremium: true, planExpiresAt: PAST_5D };
  const expiredPlus = {
    plan: 'plus',
    planTier: 'plus',
    isPlus: true,
    isPro: false,
    isPremium: true,
    plusUntil: PAST_5D,
    planExpiresAt: PAST_5D,
  };
  const expiredPlusWithStaleProFlag = {
    plan: 'plus',
    isPlus: true,
    isPro: true,
    isPremium: true,
    plusUntil: PAST_5D,
    proUntil: FUTURE_15D, // stale proUntil must NOT revive expired Plus into Pro
    planExpiresAt: PAST_5D,
  };

  assert.equal(getPlan(expiredPro, NOW), 'free');
  assert.equal(isPaid(expiredPro, NOW), false);

  assert.equal(getPlan(expiredPlus, NOW), 'free');
  assert.equal(hasAtLeast(expiredPlus, 'pro', NOW), false);
  assert.equal(getPlan(expiredPlusWithStaleProFlag, NOW), 'free');
  assert.equal(hasAtLeast(expiredPlusWithStaleProFlag, 'pro', NOW), false);

  const unifiedExpiredPlus = resolveUnifiedPlanStatus({
    uid: 'u_exp_plus',
    plan: 'plus',
    isPlus: true,
    isPremium: true,
    plusUntil: PAST_5D,
    planExpiresAt: PAST_5D,
    nowMs: NOW,
  });
  assert.equal(unifiedExpiredPlus.state, 'none');
  assert.equal(unifiedExpiredPlus.planTier, 'free');
  assert.equal(unifiedExpiredPlus.isPaid, false);
  assert.equal(unifiedExpiredPlus.isPlus, false);
});

test('3. Legacy Pro user backwards compatibility (existing Pro fields unaffected)', () => {
  const legacyPro = {
    uid: 'u_legacy_pro',
    plan: 'pro',
    isPremium: true,
    proPlanId: 'pro_monthly',
    planExpiresAt: FUTURE_15D,
  };
  assert.equal(getPlan(legacyPro, NOW), 'pro');
  assert.equal(hasAtLeast(legacyPro, 'pro', NOW), true);
  assert.equal(plusAndAbove(legacyPro, NOW), false);

  const unified = resolveUnifiedPlanStatus({
    ...legacyPro,
    nowMs: NOW,
  });
  assert.equal(unified.state, 'active');
  assert.equal(unified.planTier, 'pro');
  assert.equal(unified.isPro, true);
  assert.equal(unified.isPlus, false);
  assert.equal(unified.isPaid, true);
  assert.equal(
    getDailyAiCreditsForPlan(unified.planTier, DEFAULT_PLANS_CONFIG),
    DEFAULT_PLANS_CONFIG.pro.aiCreditsPerDay
  );
});

test('4. Pricing (999/1499/1999), annual Save 2 months (9999/14999/19999), legacy v1 auto-upgrade & Pro -> Plus credit conversion', () => {
  assert.equal(DEFAULT_PLANS_CONFIG.free.aiCreditsPerMonth, 30);
  assert.equal(DEFAULT_PLANS_CONFIG.pro.pricePkrMonthly, 999);
  assert.equal(DEFAULT_PLANS_CONFIG.pro.priceKobansMonthly, 9990);
  assert.equal(DEFAULT_PLANS_CONFIG.pro.aiCreditsPerMonth, 300);
  assert.equal(DEFAULT_PLANS_CONFIG.plus.pricePkrMonthly, 1499);
  assert.equal(DEFAULT_PLANS_CONFIG.plus.priceKobansMonthly, 14990);
  assert.equal(DEFAULT_PLANS_CONFIG.plus.aiCreditsPerMonth, 800);
  assert.equal(DEFAULT_PLANS_CONFIG.max.pricePkrMonthly, 1999);
  assert.equal(DEFAULT_PLANS_CONFIG.max.priceKobansMonthly, 19990);
  assert.equal(DEFAULT_PLANS_CONFIG.max.aiCreditsPerMonth, 2000);
  assert.equal(DEFAULT_PLANS_CONFIG.annualDiscountPercent, 17);

  assert.equal(computeAnnualPrice(999, 17), 9999);
  assert.equal(computeAnnualPrice(9990, 17), 99990);
  assert.equal(computeAnnualPrice(1499, 17), 14999);
  assert.equal(computeAnnualPrice(14990, 17), 149990);
  assert.equal(computeAnnualPrice(1999, 17), 19999);
  assert.equal(computeAnnualPrice(19990, 17), 199990);

  const catalog = buildPlansCatalog(DEFAULT_PLANS_CONFIG);
  assert.equal(catalog.pro_monthly.price_pkr, 899);
  assert.equal(catalog.pro_annual.price_pkr, 8999);
  assert.equal(catalog.plus_monthly.price_pkr, 1349);
  assert.equal(catalog.plus_annual.price_pkr, 13499);
  assert.equal(catalog.plus_annual.price_kobans, 134991);
  assert.equal(catalog.max_monthly.price_pkr, 1799);
  assert.equal(catalog.max_annual.price_pkr, 17999);
  assert.equal(catalog.max_annual.price_kobans, 179991);

  // Untouched legacy v1 Firestore doc automatically upgrades to v2 pricing
  const upgradedFromLegacy = normalizePlansConfig({
    pro: { pricePkrMonthly: 199, priceKobansMonthly: 1990 },
    plus: { pricePkrMonthly: 399, priceKobansMonthly: 3990 },
    max: { pricePkrMonthly: 699, priceKobansMonthly: 6990 },
    annualDiscountPercent: 17,
  });
  assert.equal(upgradedFromLegacy.pro.pricePkrMonthly, 999);
  assert.equal(upgradedFromLegacy.plus.pricePkrMonthly, 1499);
  assert.equal(upgradedFromLegacy.max.pricePkrMonthly, 1999);

  // Admin custom config dynamically updates catalog
  const customCfg = normalizePlansConfig({
    pricingVersion: 2,
    pro: { pricePkrMonthly: 1099, priceKobansMonthly: 10990, aiCreditsPerMonth: 350 },
    plus: { pricePkrMonthly: 1599, priceKobansMonthly: 15990, aiCreditsPerMonth: 900 },
    annualDiscountPercent: 20,
  });
  assert.equal(getPlanById('plus_monthly', customCfg).price_pkr, Math.round(1599 * 0.9));
  assert.equal(getPlanById('plus_annual', customCfg).price_pkr, Math.round(Math.round(1599 * 12 * 0.8) * 0.9));

  // Pro -> Plus credit day conversion: Math.floor(remainingProDays * proPrice / plusPrice)
  assert.equal(computeProToPlusCreditDays(15, 999, 1499), Math.floor((15 * 999) / 1499));
  assert.equal(computeProToPlusCreditDays(30, 999, 1499), Math.floor((30 * 999) / 1499));
  assert.equal(computeProToPlusCreditDays(0, 999, 1499), 0);
  assert.equal(computeProToPlusCreditDays(-5, 999, 1499), 0);
  assert.equal(getPlanTierFromPlanId('plus_annual'), 'plus');
  assert.equal(getBillingFromPlanId('plus_annual'), 'annual');
  assert.equal(getPlanTierFromPlanId('max_annual'), 'max');
  assert.equal(getBillingFromPlanId('max_annual'), 'annual');
});

test('5. Plan resolution with legacy crew doc ignores crew sharing and preserves personal tier (Max > Plus > Pro > Free)', () => {
  const crewWithPlus = {
    members: [
      { uid: 'm1', plan: 'free' },
      { uid: 'm2', plan: 'pro', planExpiresAt: FUTURE_15D },
      { uid: 'm3', plan: 'plus', plusUntil: FUTURE_30D },
    ],
  };

  assert.equal(resolveEffectiveCrewPlan(crewWithPlus, NOW), 'free');
  assert.equal(getEffectiveUserPlan({ plan: 'free' }, crewWithPlus, NOW), 'free');
  assert.equal(getEffectiveUserPlan({ plan: 'pro', planExpiresAt: FUTURE_15D }, crewWithPlus, NOW), 'pro');
  assert.equal(getEffectiveUserPlan({ plan: 'plus', plusUntil: FUTURE_30D }, crewWithPlus, NOW), 'plus');
  assert.equal(getEffectiveUserPlan({ plan: 'max', maxUntil: FUTURE_30D }, crewWithPlus, NOW), 'max');
  assert.equal(getEffectiveUserPlan({ role: 'super_admin', plan: 'free' }, crewWithPlus, NOW), 'max');
  assert.equal(
    getDailyAiCreditsForPlan(getEffectiveUserPlan({ plan: 'plus', plusUntil: FUTURE_30D }, crewWithPlus, NOW), DEFAULT_PLANS_CONFIG),
    DEFAULT_PLANS_CONFIG.plus.aiCreditsPerDay
  );
});

test('6. AI Mentors credit limits & depth gating (Free 30/mo, Pro 300/mo, Plus 800/mo, Max 2000/mo, config overrides)', () => {
  assert.equal(FREE_AI_CREDITS_PER_DAY, 30);
  assert.equal(PRO_AI_CREDITS_PER_DAY, 300);
  assert.equal(PLUS_AI_CREDITS_PER_DAY, 800);

  assert.equal(getDailyCreditsLimit('free'), 30);
  assert.equal(getDailyCreditsLimit('pro'), 300);
  assert.equal(getDailyCreditsLimit('plus'), 800);
  assert.equal(getDailyCreditsLimit('max'), 2000);
  assert.equal(
    getDailyCreditsLimit('plus', { plus: { aiCreditsPerMonth: 950 } }),
    950
  );

  // Depth 0 = Quick, 1 = Balanced, 2 = Deep, 3 = Max
  assert.equal(isDepthAllowedForPlan(0, 'free'), true);
  assert.equal(isDepthAllowedForPlan(1, 'free'), true);
  assert.equal(isDepthAllowedForPlan(2, 'free'), false);
  assert.equal(isDepthAllowedForPlan(3, 'free'), false);
  assert.equal(isDepthAllowedForPlan(2, 'pro'), true);
  assert.equal(isDepthAllowedForPlan(3, 'pro'), true);
  assert.equal(isDepthAllowedForPlan(2, 'plus'), true);
  assert.equal(isDepthAllowedForPlan(3, 'plus'), true);
});

test('7. Server /api/pro/purchase-kobans: blocks Plus->Pro with exact message, upgrades Pro->Plus without stacking leftover days, extends Plus renewal', async () => {
  const uidPlus = 'test_plus_guard_uid';
  const uidPro = 'test_pro_upgrade_uid';
  const docs = new Map<string, Record<string, any>>();

  const atomicStore: FirestoreStoreAdapter = {
    async getDoc(p) {
      const d = docs.get(p);
      return d ? structuredClone(d) : null;
    },
    async setDoc(p, data, merge = true) {
      docs.set(p, merge && docs.has(p) ? { ...docs.get(p)!, ...structuredClone(data) } : structuredClone(data));
    },
    async deleteDoc(p) {
      docs.delete(p);
    },
    async listCollection(prefix) {
      const out: Array<{ id: string; data: Record<string, any> }> = [];
      for (const [k, v] of docs.entries()) {
        if (k.startsWith(`${prefix}/`) && !k.slice(prefix.length + 1).includes('/')) {
          out.push({ id: k.slice(prefix.length + 1), data: structuredClone(v) });
        }
      }
      return out;
    },
    async runTransaction<T>(fn: (tx: FirestoreTransactionContext) => Promise<T>): Promise<T> {
      const ops: Array<() => void> = [];
      const tx: FirestoreTransactionContext = {
        getDoc: async (p) => {
          const d = docs.get(p);
          return d ? structuredClone(d) : null;
        },
        setDoc: (p, data, merge = true) => {
          ops.push(() =>
            docs.set(p, merge && docs.has(p) ? { ...docs.get(p)!, ...structuredClone(data) } : structuredClone(data))
          );
        },
        createDoc: (p, data) => {
          ops.push(() => {
            if (docs.has(p)) throw new Error(`ALREADY_EXISTS: ${p}`);
            docs.set(p, structuredClone(data));
          });
        },
        deleteDoc: (p) => {
          ops.push(() => docs.delete(p));
        },
      };
      const result = await fn(tx);
      for (const op of ops) op();
      return result;
    },
  };

  const makeVerifier = (uid: string) => async () => ({
    uid,
    email: `${uid}@boardly.test`,
    name: 'Test Student',
    emailVerified: true,
    role: 'student',
    captain: false,
    admin: false,
    superAdmin: false,
    isSuperAdmin: false,
    isAdminOrAbove: false,
  });

  // Case A: Plus user tries to buy Pro -> 409 with exact message
  docs.set(`users/${uidPlus}`, {
    uid: uidPlus,
    plan: 'plus',
    planTier: 'plus',
    isPlus: true,
    isPremium: true,
    plusUntil: new Date(Date.now() + 20 * DAY_MS).toISOString(),
    planExpiresAt: new Date(Date.now() + 20 * DAY_MS).toISOString(),
    kobans: 10000,
  });
  docs.set(`wallets/${uidPlus}`, { balance: 10000 });

  const blockRes = await handleEconomyApiRequest({
    request: new Request('http://localhost/api/pro/purchase-kobans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test' },
      body: JSON.stringify({ planId: 'pro_monthly', idempotencyKey: 't_block_1' }),
    }),
    env: {},
    storeOverride: atomicStore,
    tokenVerifierOverride: makeVerifier(uidPlus),
  });
  assert.equal(blockRes.status, 409);
  const blockJson = (await blockRes.json()) as any;
  assert.equal(blockJson.code, 'PLUS_ALREADY_INCLUDES_PRO');
  assert.equal(blockJson.error, PLUS_ALREADY_INCLUDES_PRO_MSG);
  assert.equal(blockJson.error, 'You already have Pro, which includes Plus.');

  // Case B: Pro user with 15 days left upgrades to Plus Monthly -> strictly 30 days (no Pro day stacking), 14,990 Kobans deducted
  docs.set(`users/${uidPro}`, {
    uid: uidPro,
    plan: 'pro',
    planTier: 'pro',
    isPro: true,
    isPremium: true,
    proUntil: new Date(Date.now() + 15 * DAY_MS).toISOString(),
    planExpiresAt: new Date(Date.now() + 15 * DAY_MS).toISOString(),
    kobans: 20000,
  });
  docs.set(`wallets/${uidPro}`, { balance: 20000 });

  const upgRes = await handleEconomyApiRequest({
    request: new Request('http://localhost/api/pro/purchase-kobans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test' },
      body: JSON.stringify({ planId: 'plus_monthly', idempotencyKey: 't_upg_1' }),
    }),
    env: {},
    storeOverride: atomicStore,
    tokenVerifierOverride: makeVerifier(uidPro),
  });
  assert.equal(upgRes.status, 200);
  const upgJson = (await upgRes.json()) as any;
  assert.equal(upgJson.ok, true);
  assert.equal(upgJson.planTier, 'plus');
  assert.equal(upgJson.upgradedFromPro, true);
  assert.equal(upgJson.proCreditDays, 0);
  assert.equal(upgJson.durationDays, 30);
  assert.equal(upgJson.kobansSpent, 13491);
  assert.equal(upgJson.newBalance, 6509);

  const updatedUser = docs.get(`users/${uidPro}`);
  assert.equal(updatedUser?.plan, 'plus');
  assert.equal(updatedUser?.isPlus, true);
  assert.equal(updatedUser?.isPro, false);
  assert.equal(updatedUser?.plusPlanId, 'plus_monthly');
});

test('8. Firestore security rules: config/plans before wildcard & protected Plus/AI fields', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rulesText = fs.readFileSync(rulesPath, 'utf8');

  const configPlansIdx = rulesText.indexOf('match /config/plans');
  const configWildcardIdx = rulesText.indexOf('match /config/{docId}');
  assert.ok(configPlansIdx > 0, 'match /config/plans must exist in firestore.rules');
  assert.ok(configWildcardIdx > 0, 'match /config/{docId} must exist in firestore.rules');
  assert.ok(
    configPlansIdx < configWildcardIdx,
    'match /config/plans MUST appear before match /config/{docId}'
  );

  for (const protectedKey of [
    "'plan'",
    "'planTier'",
    "'isPro'",
    "'isPlus'",
    "'proUntil'",
    "'plusUntil'",
    "'planExpiresAt'",
    "'kobans'",
    "'aiUsage'",
    "'aiCreditsUsed'",
  ]) {
    assert.ok(
      rulesText.includes(protectedKey),
      `firestore.rules must block client writes to ${protectedKey}`
    );
  }
});

test('9. PLUS badge: valid default #01 for entitled Plus users, Superadmin saves without subscription row, toggle off hides, non-Plus blocked', async () => {
  // Default settings use valid canonical default #01 (Comet Orbit) for entitled Plus users
  assert.equal(DEFAULT_PLUS_BADGE_SETTINGS.plus_badge_design, 1);
  assert.equal(DEFAULT_PLUS_BADGE_SETTINGS.plus_badge_visible, true);

  const superUid = `test_superadmin_plus_${Date.now()}`;
  const freeUid = `test_free_plus_${Date.now()}`;
  const localDb = getSharedLocalD1Database();

  const superVerifier = async () => ({
    uid: superUid,
    email: 'owner@boardly.test',
    name: 'Boardly Owner',
    emailVerified: true,
    role: 'superadmin',
    captain: true,
    admin: true,
    superAdmin: true,
    isSuperAdmin: true,
    isAdminOrAbove: true,
  });

  const freeVerifier = async () => ({
    uid: freeUid,
    email: 'student@boardly.test',
    name: 'Free Student',
    emailVerified: true,
    role: 'student',
    captain: false,
    admin: false,
    superAdmin: false,
    isSuperAdmin: false,
    isAdminOrAbove: false,
  });

  const baseNowMs = Date.now();
  const proUid = `test_pro_plus_${Date.now()}`;

  const proVerifier = async () => ({
    uid: proUid,
    email: 'pro@boardly.test',
    name: 'Pro Student',
    emailVerified: true,
    role: 'student',
    captain: false,
    admin: false,
    superAdmin: false,
    isSuperAdmin: false,
    isAdminOrAbove: false,
  });

  try {
    // 1. Superadmin with no saved design and no subscription row -> GET safely falls back to valid default #01
    const getInitial = await handlePlusBadgeRequest({
      request: new Request('http://localhost/api/plus-badge', {
        method: 'GET',
        headers: { Authorization: 'Bearer fake_super_token' },
      }),
      env: {},
      dbOverride: localDb,
      nowMs: baseNowMs,
      tokenVerifierOverride: superVerifier,
    });
    assert.equal(getInitial.status, 200);
    const initialJson = (await getInitial.json()) as any;
    assert.equal(initialJson.ok, true);
    assert.equal(initialJson.activePlus, true);
    assert.equal(initialJson.planTier, 'max');
    assert.equal(initialJson.plus_badge_id, 1);
    assert.equal(initialJson.plus_badge_design, 1);
    assert.equal(initialJson.plusBadge, 1);

    // 2. Superadmin picks design #12 and saves -> succeeds (200) without PLUS_REQUIRED error
    const putSave = await handlePlusBadgeRequest({
      request: new Request('http://localhost/api/plus-badge', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake_super_token',
        },
        body: JSON.stringify({ plus_badge_design: 12, plus_badge_visible: true }),
      }),
      env: {},
      dbOverride: localDb,
      nowMs: baseNowMs + 1000,
      tokenVerifierOverride: superVerifier,
    });
    assert.equal(putSave.status, 200);
    const saveJson = (await putSave.json()) as any;
    assert.equal(saveJson.ok, true);
    assert.equal(saveJson.plus_badge_design, 12);
    assert.equal(saveJson.plus_badge_visible, true);
    assert.equal(saveJson.plusBadge, 12);

    // 3. Reload (GET) -> returns saved design #12
    const getSaved = await handlePlusBadgeRequest({
      request: new Request('http://localhost/api/plus-badge', {
        method: 'GET',
        headers: { Authorization: 'Bearer fake_super_token' },
      }),
      env: {},
      dbOverride: localDb,
      nowMs: baseNowMs + 2000,
      tokenVerifierOverride: superVerifier,
    });
    assert.equal(getSaved.status, 200);
    const savedJson = (await getSaved.json()) as any;
    assert.equal(savedJson.plus_badge_design, 12);
    assert.equal(savedJson.plus_badge_visible, true);
    assert.equal(savedJson.plusBadge, 12);

    // 4. Turn "Show my badge" off -> saves and resolves plusBadge to null
    const putHide = await handlePlusBadgeRequest({
      request: new Request('http://localhost/api/plus-badge', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake_super_token',
        },
        body: JSON.stringify({ plus_badge_design: 12, plus_badge_visible: false }),
      }),
      env: {},
      dbOverride: localDb,
      nowMs: baseNowMs + 5000,
      tokenVerifierOverride: superVerifier,
    });
    assert.equal(putHide.status, 200);
    const hideJson = (await putHide.json()) as any;
    assert.equal(hideJson.ok, true);
    assert.equal(hideJson.plus_badge_design, 12);
    assert.equal(hideJson.plus_badge_visible, false);
    assert.equal(hideJson.plusBadge, null);

    // 5. Non-Plus Free user attempting to save -> still receives 403 PLUS_REQUIRED
    const putFree = await handlePlusBadgeRequest({
      request: new Request('http://localhost/api/plus-badge', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake_free_token',
        },
        body: JSON.stringify({ plus_badge_design: 5, plus_badge_visible: true }),
      }),
      env: {},
      dbOverride: localDb,
      nowMs: baseNowMs + 6000,
      tokenVerifierOverride: freeVerifier,
    });
    assert.equal(putFree.status, 403);
    const freeJson = (await putFree.json()) as any;
    assert.equal(freeJson.code, 'PLUS_REQUIRED');
    assert.equal(
      freeJson.error,
      'An active Boardly Pro plan is required to customize and save a PRO badge.'
    );

    // 6. Pro-only (non-Plus) user attempting to save -> still receives 403 PLUS_REQUIRED
    const putPro = await handlePlusBadgeRequest({
      request: new Request('http://localhost/api/plus-badge', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake_pro_token',
        },
        body: JSON.stringify({ plus_badge_design: 5, plus_badge_visible: true }),
      }),
      env: {},
      dbOverride: localDb,
      nowMs: baseNowMs + 7000,
      tokenVerifierOverride: proVerifier,
    });
    assert.equal(putPro.status, 403);
    const proJson = (await putPro.json()) as any;
    assert.equal(proJson.code, 'PLUS_REQUIRED');
  } finally {
    await localDb
      .prepare('DELETE FROM user_plus_badge WHERE user_id = ?1')
      .bind(superUid)
      .run();
  }
});

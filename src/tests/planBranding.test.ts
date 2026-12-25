import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PlanSeal } from '../components/ui/PlanSeal';
import { createDefaultAdsConfig, normalizeAdsConfig } from '../config/ads';
import { buildPlansCatalog, resolveUnifiedPlanStatus } from '../config/plans';
import { en } from '../i18n/locales/en';
import { getPlanEmailStyle } from '../lib/emails';
import {
  BOARDLY_PLANS,
  formatPlanLabel,
  formatPlanPassLabel,
  getPlan,
  getPlanTierFromPlanId,
  normalizePlanTier,
} from '../lib/planTier';

test('Plus, Pro and Max retain the original tier IDs, price order, benefits and payment SKUs', () => {
  const catalog = buildPlansCatalog();
  for (const row of [
    ['pro', 'Boardly Plus', 999, 9999, 9990, 99990, 300, 30, 2],
    ['plus', 'Boardly Pro', 1499, 14999, 14990, 149990, 800, 60, 5],
    ['max', 'Boardly Max', 1999, 19999, 19990, 199990, 2000, 120, 10],
  ] as const) {
    const [tier, label, monthlyPkr, annualPkr, monthlyKobans, annualKobans, credits, tests, pdfs] = row;
    const monthlyId = `${tier}_monthly` as const;
    const annualId = `${tier}_annual` as const;
    assert.equal(catalog[monthlyId].id, monthlyId);
    assert.equal(catalog[annualId].id, annualId);
    assert.equal(getPlanTierFromPlanId(monthlyId), tier);
    assert.equal(getPlanTierFromPlanId(annualId), tier);
    assert.equal(catalog[monthlyId].price_pkr, monthlyPkr);
    assert.equal(catalog[annualId].price_pkr, annualPkr);
    assert.equal(catalog[monthlyId].price_kobans, monthlyKobans);
    assert.equal(catalog[annualId].price_kobans, annualKobans);
    assert.equal(catalog[monthlyId].name, `${label} · Monthly`);
    assert.equal(catalog[annualId].name, `${label} · Annual`);
    assert.equal(formatPlanLabel(tier), label);
    assert.equal(getPlanEmailStyle(tier).name, label);
    assert.equal(BOARDLY_PLANS[tier].limits.aiCreditsPerMonth, credits);
    assert.equal(BOARDLY_PLANS[tier].limits.testsPerDay, tests);
    assert.equal(BOARDLY_PLANS[tier].limits.pdfDownloadsPerHour, pdfs);
  }
  assert.equal(en['plans.upgradeToPro'], 'Get Boardly Plus');
  assert.equal(en['plans.upgradeToPlus'], 'Get Boardly Pro');
});

test('existing subscriptions and historical aliases keep their entitlement and pending receipts use the stable SKU', () => {
  const nowMs = Date.parse('2026-01-01T00:00:00Z');
  assert.equal(normalizePlanTier('Boardly Plus'), 'plus');
  assert.equal(normalizePlanTier('Boardly Pro'), 'pro');
  assert.equal(getPlan({ plan: 'pro_monthly', planExpiresAt: nowMs + 86400000 }, nowMs), 'pro');
  assert.equal(getPlan({ plan: 'plus_monthly', planExpiresAt: nowMs + 86400000 }, nowMs), 'plus');
  const result = resolveUnifiedPlanStatus({
    uid: 'test-user',
    pendingRequests: [{ id: 'payment', status: 'pending', planId: 'plus_annual', planName: 'Boardly Plus · Annual' }],
    nowMs,
  });
  assert.equal(result.pendingRequest?.planId, 'plus_annual');
  assert.equal(result.pendingRequest?.planName, formatPlanPassLabel('plus', 'annual'));
  assert.equal(result.pendingRequest?.planName, 'Boardly Pro · Annual');
  assert.equal(result.pendingRequest?.amountPkr, 14999);
  const legacy = resolveUnifiedPlanStatus({
    uid: 'legacy-user',
    pendingRequests: [{ id: 'older-payment', status: 'pending', plan: 'pro_monthly', planName: 'Boardly Pro', amount_pkr: 979 }],
    nowMs,
  });
  assert.equal(legacy.pendingRequest?.planName, 'Boardly Plus · Monthly');
  assert.equal(legacy.pendingRequest?.amountPkr, 979);
});

test('old built-in ad wording follows the new names without changing custom promos', () => {
  const config = createDefaultAdsConfig();
  const mentor = config.offers.find((offer) => offer.id === 'mentor')!;
  mentor.text = 'Pro gives you 50 AI Mentor credits a day.';
  mentor.buttonLabel = 'See Pro';
  const custom = { ...mentor, id: 'custom', title: 'Pro design feedback' };
  config.offers.push(custom);
  const [{ text, buttonLabel }] = normalizeAdsConfig(config).offers.filter((offer) => offer.id === 'mentor');
  assert.match(text, /Plus gives you 300/);
  assert.equal(buttonLabel, 'See Plus');
  assert.equal(normalizeAdsConfig(config).offers.find((offer) => offer.id === custom.id)?.title, custom.title);
});


test('rendered plan seals show Plus on one chevron, Pro on two, and Max without an orbiting dot', () => {
  const render = (tier: 'pro' | 'plus' | 'max') =>
    renderToStaticMarkup(createElement(PlanSeal, { tier, showLabel: true }));
  assert.match(render('pro'), /Boardly Plus/);
  assert.match(render('pro'), /boardly-seal-p"/);
  assert.match(render('plus'), /Boardly Pro/);
  assert.match(render('plus'), /boardly-seal-c2"/);
  const max = render('max');
  assert.match(max, /Boardly Max/);
  for (const glyph of ['ring', 'disc', 'shine', 'star', 'm1', 'm2', 'm3']) {
    assert.ok(max.includes('boardly-seal-' + glyph), 'Max keeps ' + glyph);
  }
  assert.doesNotMatch(max, /boardly-seal-orbit/);
});

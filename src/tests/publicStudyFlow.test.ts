import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSignupRedirectUrl } from '../utils/routeGuards';
import { buildPlansCatalog, buildPlanComparisonRows } from '../config/plans';
import { DEFAULT_PLANS_CONFIG } from '../lib/planTier';
import { getDailyCreditsLimit } from '../utils/aiMentorsLogic';

test('signup keeps the selected chapter and rejects external or looping targets', () => {
  const url = new URL(buildSignupRedirectUrl('/mcqs/physics', '?chapter=1', '#samples'), 'https://boardly.cfd');
  assert.equal(url.searchParams.get('redirect'), '/mcqs/physics?chapter=1#samples');
  for (const path of ['/login', '/signup', '//example.org', '/%2Fexample.org']) {
    assert.equal(buildSignupRedirectUrl(path), '/signup');
  }
});

test('Max comparison, monthly and annual offers and AI logic share the configured cap', () => {
  for (const limit of [1200, 2100]) {
    const config = { ...DEFAULT_PLANS_CONFIG, max: { ...DEFAULT_PLANS_CONFIG.max, aiCreditsPerMonth: limit } };
    const catalog = buildPlansCatalog(config);
    assert.equal(catalog.max_monthly.ai_credits_per_month, limit);
    assert.equal(catalog.max_annual.ai_credits_per_month, limit);
    assert.equal(buildPlanComparisonRows(config).find(row => row.feature === 'AI Credits / Month')?.max, limit.toLocaleString() + ' / month');
    assert.equal(getDailyCreditsLimit('max', config), limit);
  }
});

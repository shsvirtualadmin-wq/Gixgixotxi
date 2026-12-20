import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDailyPostQuotaStatus } from '../src/config/postLimits';
import { readConfirmedPostQuota, quotaForAccount } from '../src/utils/confirmedPostQuota';

const now = Date.parse('2026-12-20T07:48:00Z');

test('a paid quota never combines server usage with the startup Free default', () => {
  const server = buildDailyPostQuotaStatus({ plan:'max', usedToday: 10, nowMs: now });
  const snapshot = readConfirmedPostQuota(server, now);
  assert.ok(snapshot);
  const rendered = quotaForAccount({ uid: 'paid', ...snapshot }, 'paid', now);
  assert.equal(rendered?.plan, 'max');
  assert.equal(rendered?.remaining, 40);
  assert.equal(rendered?.limitReached, false);
});

test('no response, invalid data and stale or cross-account quota stay unknown', () => {
  assert.equal(quotaForAccount(null, 'paid', now), null);
  const valid = buildDailyPostQuotaStatus({ plan:'free', usedToday: 8, nowMs: now });
  assert.equal(readConfirmedPostQuota({ ...valid, usedToday: NaN }, now), null);
  assert.equal(quotaForAccount({ uid: 'paid', ...valid }, 'another', now), null);
  assert.equal(quotaForAccount({ uid: 'paid', ...valid }, 'paid', valid.resetAtMs), null);
});

test('a real server-confirmed limit is still enforced', () => {
  const snapshot = buildDailyPostQuotaStatus({ plan:'max', usedToday:50, nowMs:now });
  assert.equal(quotaForAccount({ uid:'paid', ...snapshot }, 'paid', now)?.limitReached, true);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { dashboardGreeting, dashboardStreakSummary, knownCounter } from '../src/utils/studentDashboardState.ts';
import type { StreakSnapshot } from '../src/services/boardlyStreakService.ts';

const shift = (day: string, offset: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + offset * 86_400_000).toISOString().slice(0, 10);

const fixture = (overrides: Partial<StreakSnapshot> = {}) => ({
  summaryReady: true,
  historyStatus: 'ready',
  todayKey: '2026-12-19',
  state: { current: 2 },
  days: { '2026-12-15': { doneCount: 1 }, '2026-12-18': { doneCount: 1 } },
  ...overrides,
} as StreakSnapshot);

test('streak uses summary while loading history and does not display invented zeroes', () => {
  assert.deepEqual(dashboardStreakSummary(null, shift), { count: null, unavailable: false, segments: [] });
  assert.deepEqual(dashboardStreakSummary(fixture({ summaryReady: false, error: 'offline' }), shift),
    { count: null, unavailable: true, segments: [] });
  assert.equal(dashboardStreakSummary(fixture({ loading: true, historyStatus: 'loading' }), shift).count, 2);
  assert.deepEqual(dashboardStreakSummary(fixture({ historyStatus: 'unavailable' }), shift).segments, []);
});

test('weekly markers use completed calendar dates, not consecutive count', () => {
  assert.deepEqual(dashboardStreakSummary(fixture(), shift).segments, ['', '', 'db-on', '', '', 'db-on', 'db-nx']);
});

test('greeting follows the current clock and never renders a placeholder name while loading', () => {
  assert.equal(dashboardGreeting(9, '', true), null);
  assert.equal(dashboardGreeting(12, 'Ali', true), 'Good afternoon, Ali! Ready to practice today?');
  assert.equal(dashboardGreeting(18, '', false), 'Good evening! Ready to practice today?');
});

test('known counts preserve a real zero without converting absent wallet balances to zero', () => {
  for (const invalid of [undefined, null, '', ' ', -1, 1.5, Infinity, true, 'XP']) {
    assert.equal(knownCounter(invalid), null);
  }
  assert.equal(knownCounter(0), 0);
  assert.equal(knownCounter('121'), 121);
});

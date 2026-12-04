import assert from 'node:assert/strict';
import {
  DEFAULT_STREAK_TIMEZONE,
  applyStreakAction,
  createEmptyDayDoc,
  formatDayKeyInTz,
  formatTimeLeftToday,
  hydrateLegacyStreakState,
  msUntilNextLocalMidnight,
  reconcileStreakState,
  type StreakStateDoc,
} from '../services/boardlyStreakService';

console.log('Running Asia/Karachi (UTC+5) streak midnight rollover & continuity tests...');

// 1. Default timezone is Asia/Karachi (UTC+5)
assert.equal(DEFAULT_STREAK_TIMEZONE, 'Asia/Karachi');

// 2. 23:55 PKT on 2026-06-15 is 18:55 UTC on 2026-06-15
const beforeMidnightPkt = new Date('2026-06-15T18:55:00.000Z');
// 00:05 PKT on 2026-06-16 is 19:05 UTC on 2026-06-15
const afterMidnightPkt = new Date('2026-06-15T19:05:00.000Z');

const dayBefore = formatDayKeyInTz(beforeMidnightPkt, 'Asia/Karachi');
const dayAfter = formatDayKeyInTz(afterMidnightPkt, 'Asia/Karachi');

assert.equal(dayBefore, '2026-06-15', '18:55 UTC must be 2026-06-15 in Asia/Karachi (23:55 PKT)');
assert.equal(dayAfter, '2026-06-16', '19:05 UTC must roll over to 2026-06-16 in Asia/Karachi (00:05 PKT)');

// 3. Countdown reflects PKT midnight (not UTC midnight)
const timeLeftBefore = formatTimeLeftToday(beforeMidnightPkt, 'Asia/Karachi');
const timeLeftAfter = formatTimeLeftToday(afterMidnightPkt, 'Asia/Karachi');
assert.equal(timeLeftBefore, '0h 05m left today');
assert.equal(timeLeftAfter, '23h 55m left today');

const msBefore = msUntilNextLocalMidnight(beforeMidnightPkt, 'Asia/Karachi');
assert.ok(msBefore >= 299_000 && msBefore <= 301_000, `Expected ~5 min until PKT midnight, got ${msBefore}ms`);

// 4. Continuity across midnight: active yesterday -> NOT reset, increments on today's activity
const activeYesterday: StreakStateDoc = {
  current: 11,
  best: 14,
  lostStreak: 0,
  lastActiveDay: dayBefore,
  tz: 'Asia/Karachi',
  unlocked: [3, 7],
};

const recAtMidnight = reconcileStreakState(activeYesterday, dayAfter);
assert.equal(recAtMidnight.didReset, false, 'Streak active yesterday must NOT reset at PKT midnight');
assert.equal(recAtMidnight.state.current, 11);
assert.equal(recAtMidnight.state.best, 14);

const afterActivity = applyStreakAction(
  recAtMidnight.state,
  createEmptyDayDoc(),
  'doubt',
  'doubt_pkt_rollover_1',
  dayAfter,
  'Asia/Karachi'
);
assert.equal(afterActivity.changed, true);
assert.equal(afterActivity.streakIncreased, true);
assert.equal(afterActivity.nextState.current, 12);
assert.equal(afterActivity.nextState.best, 14);
assert.equal(afterActivity.nextState.lastActiveDay, '2026-06-16');

// 5. Missing a full PKT day (gap >= 2) resets current while preserving best & lostStreak
const missedTwoDaysLater = reconcileStreakState(activeYesterday, '2026-06-17');
assert.equal(missedTwoDaysLater.didReset, true);
assert.equal(missedTwoDaysLater.state.current, 0);
assert.equal(missedTwoDaysLater.state.best, 14);
assert.equal(missedTwoDaysLater.state.lostStreak, 11);

// 6. Legacy user document hydration preserves existing streak without resetting
const legacy = hydrateLegacyStreakState(
  {
    streak: 9,
    longestStreak: 19,
    lastStudyDate: '2026-06-15T18:40:00.000Z', // 23:40 PKT on 2026-06-15
  },
  'Asia/Karachi'
);
assert.ok(legacy, 'Legacy user streak fields must hydrate into StreakStateDoc');
assert.equal(legacy.current, 9);
assert.equal(legacy.best, 19);
assert.equal(legacy.lastActiveDay, '2026-06-15');
const recLegacy = reconcileStreakState(legacy, dayAfter);
assert.equal(recLegacy.didReset, false);
assert.equal(recLegacy.state.current, 9);

console.log('✓ All Asia/Karachi (UTC+5) streak midnight rollover & continuity tests passed!');

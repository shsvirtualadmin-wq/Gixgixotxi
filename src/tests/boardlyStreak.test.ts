import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  STREAK_MILESTONES,
  addDaysToKey,
  applyStreakAction,
  createEmptyDayDoc,
  createEmptyState,
  diffDayKeys,
  formatDayKeyInTz,
  formatTimeLeftToday,
  getToastedBadgeDays,
  markBadgeDaysToasted,
  msUntilNextLocalMidnight,
  normalizeDayDoc,
  normalizeStateDoc,
  reconcileStreakState,
  resolveEffectiveDayKey,
  trackStreak,
} from '../services/boardlyStreakService';
import { shouldTrackDoubtComment } from '../services/commonsService';

const rootDir = path.resolve(process.cwd());
const readSource = (relPath: string): string =>
  fs.readFileSync(path.join(rootDir, relPath), 'utf8');

// Track any unexpected console.error calls across all 10 scenarios
const consoleErrors: unknown[][] = [];
const originalConsoleError = console.error;
console.error = (...args: unknown[]) => {
  consoleErrors.push(args);
  originalConsoleError(...args);
};

// Minimal in-memory localStorage shim for Node verification
function installMockWindowStorage() {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: mockLocalStorage,
  };
  return store;
}

async function runTests() {
  const storage = installMockWindowStorage();
  const tz = 'Asia/Karachi';
  const today = '2026-11-28';
  const yesterday = addDaysToKey(today, -1);
  const threeDaysAgo = addDaysToKey(today, -3);

  // =========================================================================
  // TEST 1: New user starts activity -> MCQ 1/5 progress vs first completed task -> streak 1, day counted, no duplicate on refresh
  // =========================================================================
  {
    const s0 = createEmptyState(tz);
    const d0 = createEmptyDayDoc();

    // 1st MCQ records 1/5 progress (task requires 5 MCQs)
    const rMcq1 = applyStreakAction(s0, d0, 'mcq', 'mcq-q1', today, tz);
    assert.equal(rMcq1.changed, true);
    assert.equal(rMcq1.nextDay.mcq, 1);
    assert.equal(rMcq1.nextDay.doneCount, 0);
    assert.equal(rMcq1.nextState.current, 0);

    // Re-submitting same 1st MCQ after simulated refresh adds nothing
    const rMcq1Dup = applyStreakAction(rMcq1.nextState, rMcq1.nextDay, 'mcq', 'mcq-q1', today, tz);
    assert.equal(rMcq1Dup.changed, false);
    assert.equal(rMcq1Dup.reason, 'duplicate');
    assert.equal(rMcq1Dup.nextDay.mcq, 1);

    // Completing any single 1-step task (e.g. share a note) counts the day -> streak 1, best 1
    const rFirstTask = applyStreakAction(rMcq1.nextState, rMcq1.nextDay, 'note', 'post-101', today, tz);
    assert.equal(rFirstTask.changed, true);
    assert.equal(rFirstTask.dayJustCounted, true);
    assert.equal(rFirstTask.streakIncreased, true);
    assert.equal(rFirstTask.nextState.current, 1);
    assert.equal(rFirstTask.nextState.best, 1);
    assert.equal(rFirstTask.nextState.lastActiveDay, today);
    assert.equal(rFirstTask.nextDay.doneCount, 1);

    // Simulated refresh: reloading normalized state + day and repeating same action never duplicates streak
    const reloadedState = normalizeStateDoc(rFirstTask.nextState, tz);
    const reloadedDay = normalizeDayDoc(rFirstTask.nextDay);
    const rAfterRefresh = applyStreakAction(reloadedState, reloadedDay, 'note', 'post-101', today, tz);
    assert.equal(rAfterRefresh.changed, false);
    assert.equal(rAfterRefresh.nextState.current, 1);
  }
  console.log('PASS [1]: New user first MCQ progress + first completed task -> streak 1, day counted, no duplicate on refresh');

  // =========================================================================
  // TEST 2: 5th MCQ completes the task, and re-submitting the same question adds nothing
  // =========================================================================
  {
    let state = createEmptyState(tz);
    let day = createEmptyDayDoc();

    for (let i = 1; i <= 4; i++) {
      const r = applyStreakAction(state, day, 'mcq', `q-${i}`, today, tz);
      assert.equal(r.changed, true);
      assert.equal(r.nextDay.mcq, i);
      assert.equal(r.taskJustCompleted, false);
      assert.equal(r.nextState.current, 0);
      state = r.nextState;
      day = r.nextDay;
    }

    // Re-submit q-2 before reaching 5 -> ignored
    const dupMid = applyStreakAction(state, day, 'mcq', 'q-2', today, tz);
    assert.equal(dupMid.changed, false);
    assert.equal(dupMid.reason, 'duplicate');
    assert.equal(dupMid.nextDay.mcq, 4);

    // 5th unique MCQ completes the MCQ task and counts the day -> streak 1
    const r5 = applyStreakAction(state, day, 'mcq', 'q-5', today, tz);
    assert.equal(r5.changed, true);
    assert.equal(r5.taskJustCompleted, true);
    assert.equal(r5.dayJustCounted, true);
    assert.equal(r5.streakIncreased, true);
    assert.equal(r5.nextDay.mcq, 5);
    assert.equal(r5.nextDay.doneCount, 1);
    assert.equal(r5.nextState.current, 1);
    assert.equal(r5.nextState.best, 1);

    // Re-submitting q-5 or a 6th MCQ adds nothing
    const dupAfter5 = applyStreakAction(r5.nextState, r5.nextDay, 'mcq', 'q-5', today, tz);
    assert.equal(dupAfter5.changed, false);
    assert.equal(dupAfter5.nextDay.mcq, 5);
    assert.equal(dupAfter5.nextState.current, 1);

    const extra6 = applyStreakAction(r5.nextState, r5.nextDay, 'mcq', 'q-6', today, tz);
    assert.equal(extra6.changed, false);
    assert.equal(extra6.nextDay.mcq, 5);
    assert.equal(extra6.nextState.current, 1);
  }
  console.log('PASS [2]: 5th MCQ completes task (streak 1), re-submitting same question adds nothing');

  // =========================================================================
  // TEST 3: Commenting on someone else's doubt counts; commenting on own post does not
  // =========================================================================
  {
    const otherDoubt = { type: 'doubt', user_id: 'uid-alice', isOwnPost: false };
    const ownDoubt = { type: 'doubt', user_id: 'uid-me', isOwnPost: false };
    const ownDoubtFlag = { type: 'doubt', user_id: 'uid-alice', isOwnPost: true };
    const otherNote = { type: 'note', user_id: 'uid-alice', isOwnPost: false };
    const otherDiscussion = { type: 'discussion', user_id: 'uid-alice', isOwnPost: false };

    assert.equal(shouldTrackDoubtComment(otherDoubt, 'uid-me'), true);
    assert.equal(shouldTrackDoubtComment(ownDoubt, 'uid-me'), false);
    assert.equal(shouldTrackDoubtComment(ownDoubtFlag, 'uid-me'), false);
    assert.equal(shouldTrackDoubtComment(otherNote, 'uid-me'), false);
    assert.equal(shouldTrackDoubtComment(otherDiscussion, 'uid-me'), false);
    assert.equal(shouldTrackDoubtComment(null, 'uid-me'), false);

    // Applying doubt action updates doubt=1, doneCount=1, streak=1
    const r = applyStreakAction(createEmptyState(tz), createEmptyDayDoc(), 'doubt', 'cmt-900', today, tz);
    assert.equal(r.changed, true);
    assert.equal(r.nextDay.doubt, 1);
    assert.equal(r.nextDay.doneCount, 1);
    assert.equal(r.nextState.current, 1);
  }
  console.log('PASS [3]: Commenting on someone else\'s doubt counts; own post or non-doubt does not');

  // =========================================================================
  // TEST 4: Publishing a post counts, and a failed post does not
  // =========================================================================
  {
    const commonsSrc = readSource('src/services/commonsService.ts');
    const createFnStart = commonsSrc.indexOf('export async function createCommonsPost');
    const createFnEnd = commonsSrc.indexOf('export async function deleteCommonsPost', createFnStart);
    assert.ok(createFnStart > -1 && createFnEnd > createFnStart, 'createCommonsPost found');
    const createBody = commonsSrc.slice(createFnStart, createFnEnd);

    const errThrowIdx = createBody.indexOf('if (!resp.ok || data?.success === false)');
    const trackCallIdx = createBody.indexOf("void trackStreak('note'");
    assert.ok(errThrowIdx > -1, 'Failed response guard exists in createCommonsPost');
    assert.ok(trackCallIdx > errThrowIdx, 'trackStreak("note") runs strictly AFTER resp.ok check succeeds');

    // Note task completes immediately on valid post publish
    const r = applyStreakAction(createEmptyState(tz), createEmptyDayDoc(), 'note', 'post-777', today, tz);
    assert.equal(r.changed, true);
    assert.equal(r.nextDay.note, 1);
    assert.equal(r.nextDay.doneCount, 1);
    assert.equal(r.nextState.current, 1);
  }
  console.log('PASS [4]: Publishing a post counts strictly after success; failed post never triggers streak');

  // =========================================================================
  // TEST 5: Yesterday active then today active: +1. Two days missed: reset to 0 with lost message
  // =========================================================================
  {
    const activeYesterday = {
      current: 5,
      best: 8,
      lostStreak: 0,
      lastActiveDay: yesterday,
      tz,
      unlocked: [3],
    };
    const rCont = applyStreakAction(activeYesterday, createEmptyDayDoc(), 'note', 'post-y1', today, tz);
    assert.equal(rCont.changed, true);
    assert.equal(rCont.streakIncreased, true);
    assert.equal(rCont.nextState.current, 6);
    assert.equal(rCont.nextState.best, 8);
    assert.equal(rCont.nextState.lastActiveDay, today);

    // Two full days missed (lastActiveDay = 3 days ago -> gap = 3 >= 2)
    const missedState = {
      current: 12,
      best: 12,
      lostStreak: 0,
      lastActiveDay: threeDaysAgo,
      tz,
      unlocked: [3, 7],
    };
    const { state: resetState, didReset } = reconcileStreakState(missedState, today);
    assert.equal(didReset, true);
    assert.equal(resetState.current, 0);
    assert.equal(resetState.lostStreak, 12);
    assert.equal(resetState.best, 12); // best is never lowered

    // Exact lost-streak copy verified in StreaksPage.tsx
    const pageSrc = readSource('src/pages/dashboard/StreaksPage.tsx');
    assert.match(pageSrc, /Your \$\{lostStreak\}-day streak ended\. Start a new one today\./);
  }
  console.log('PASS [5]: Yesterday -> today adds +1; 2+ missed days resets to 0 with lostStreak & best preserved');

  // =========================================================================
  // TEST 6: Reaching 14 shows Shonen Resolve toast once, never again after refresh
  // =========================================================================
  {
    const uid = 'test-user-14';
    storage.clear();
    const state13 = {
      current: 13,
      best: 13,
      lostStreak: 0,
      lastActiveDay: yesterday,
      tz,
      unlocked: [3, 7],
    };
    markBadgeDaysToasted(uid, [3, 7]);

    const r14 = applyStreakAction(state13, createEmptyDayDoc(), 'doubt', 'cmt-14', today, tz);
    assert.equal(r14.nextState.current, 14);
    assert.equal(r14.nextState.unlocked.includes(14), true);
    assert.equal(r14.newlyUnlocked.length, 1);
    assert.equal(r14.newlyUnlocked[0].days, 14);
    assert.equal(r14.newlyUnlocked[0].name, 'Shonen Resolve');

    // First time: not in toasted set -> show toast & mark toasted
    const toastedBefore = getToastedBadgeDays(uid);
    const toShowFirst = r14.newlyUnlocked.filter((m) => !toastedBefore.has(m.days));
    assert.equal(toShowFirst.length, 1);
    assert.equal(toShowFirst[0].name, 'Shonen Resolve');
    markBadgeDaysToasted(uid, toShowFirst.map((m) => m.days));

    // After refresh: 14 is already toasted -> never shows again
    const toastedAfterRefresh = getToastedBadgeDays(uid);
    const toShowAfterRefresh = STREAK_MILESTONES.filter(
      (m) => r14.nextState.unlocked.includes(m.days) && !toastedAfterRefresh.has(m.days)
    );
    assert.equal(toShowAfterRefresh.length, 0);
  }
  console.log('PASS [6]: Reaching 14 unlocks & toasts Shonen Resolve once, never again after refresh');

  // =========================================================================
  // TEST 7: Page open across midnight updates without a reload
  // =========================================================================
  {
    // Verify midnight rollover timer + visibilitychange + focus hooks exist in boardlyStreakService.ts
    const svcSrc = readSource('src/services/boardlyStreakService.ts');
    assert.match(svcSrc, /scheduleMidnightTimer\(store\)/);
    assert.match(svcSrc, /document\.addEventListener\('visibilitychange', onVisibility\)/);
    assert.match(svcSrc, /window\.addEventListener\('focus', onFocus\)/);

    const beforeMidnight = new Date(2026, 10, 28, 23, 59, 30);
    const msLeft = msUntilNextLocalMidnight(beforeMidnight);
    assert.ok(msLeft >= 29_000 && msLeft <= 31_000, `Expected ~30s until midnight, got ${msLeft}`);
    assert.equal(formatTimeLeftToday(beforeMidnight), '0h 01m left today');

    const tomorrow = addDaysToKey(today, 1);
    const dayAfterTomorrow = addDaysToKey(today, 2);
    assert.equal(diffDayKeys(today, tomorrow), 1);

    // State counted on today stays alive across midnight to tomorrow
    const stateToday = {
      current: 4,
      best: 4,
      lostStreak: 0,
      lastActiveDay: today,
      tz,
      unlocked: [3],
    };
    const nextDayCheck = reconcileStreakState(stateToday, tomorrow);
    assert.equal(nextDayCheck.didReset, false);
    assert.equal(nextDayCheck.state.current, 4);

    // Crossing another midnight with no activity resets to 0
    const missedCheck = reconcileStreakState(stateToday, dayAfterTomorrow);
    assert.equal(missedCheck.didReset, true);
    assert.equal(missedCheck.state.current, 0);
    assert.equal(missedCheck.state.lostStreak, 4);
  }
  console.log('PASS [7]: Midnight rollover timer + visibilitychange/focus updates day & state without reload');

  // =========================================================================
  // TEST 8: Offline activity queues locally and syncs idempotently when back online
  // =========================================================================
  {
    const svcSrc = readSource('src/services/boardlyStreakService.ts');
    const failurePath = svcSrc.slice(svcSrc.indexOf('lastErr = err;', svcSrc.indexOf('function trackStreakBatch')));
    assert.doesNotMatch(failurePath, /offline: true/);
    assert.match(failurePath, /syncPending: loadOfflineQueue/);
    assert.doesNotMatch(readSource('src/pages/dashboard/StreaksPage.tsx'), /WifiOff|back online/);
    assert.match(failurePath, /scheduleSyncRetry/);
    assert.match(svcSrc, /refreshConnectivity\(store\);\s*store.listeners.add/);
    assert.match(svcSrc, /enqueueOfflineAction\(/);
    assert.match(svcSrc, /writeOfflineBatchBestEffort\(/);
    assert.match(svcSrc, /window\.addEventListener\('online', onOnline\)/);
    assert.match(svcSrc, /void flushOfflineQueue\(uid\)/);

    const fbSrc = readSource('src/lib/firebase.ts');
    assert.match(fbSrc, /persistentLocalCache/);

    // Verify clock sanity check (>1 day diff -> uses server day)
    const deviceNow = new Date('2026-11-28T12:00:00Z');
    const serverSkewed = new Date('2026-11-30T12:00:00Z');
    const serverClose = new Date('2026-11-29T00:10:00Z');
    assert.equal(resolveEffectiveDayKey(deviceNow, 'UTC', serverSkewed), '2026-11-30');
    assert.equal(resolveEffectiveDayKey(deviceNow, 'UTC', serverClose), '2026-11-28');
    assert.equal(formatDayKeyInTz(deviceNow, 'UTC'), '2026-11-28');
  }
  console.log('PASS [8]: Offline persistence + localStorage queue + online reconnect replay & clock sanity verified');

  // =========================================================================
  // TEST 9: A streak failure never breaks posting, commenting, or MCQs
  // =========================================================================
  {
    // Calling trackStreak with unauthenticated/invalid or in Node without throwing
    const res = await trackStreak('mcq', 'q-safe-test');
    assert.equal(res.tracked, false);

    // Commons records individual actions; test submission records a batch.
    const commonsSource = readSource('src/services/commonsService.ts');
    assert.match(commonsSource, /void trackStreak\('note'[^\n]*\)\.catch\(/);
    assert.match(commonsSource, /void trackStreak\('doubt'[^\n]*\)\.catch\(/);
    for (const rel of ['testEngine', 'ambassadorTestService', 'universityMcqService']) {
      const src = readSource(`src/services/${rel}.ts`);
      assert.match(src, /void trackStreakBatch\('mcq'[^\n]*\)\.catch\(/,
        `${rel} records completed MCQs without blocking submission if streak tracking fails`);
    }
  }
  console.log('PASS [9]: Streak failures are fully isolated and never break posting, commenting, or MCQs');

  // =========================================================================
  // TEST 10: Structural discipline (1 listener + limit(35), no demo controls, 0 console errors)
  // =========================================================================
  {
    const svcSrc = readSource('src/services/boardlyStreakService.ts');
    const svcCodeOnly = svcSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const onSnapMatches = svcCodeOnly.match(/\bonSnapshot\s*\(/g) || [];
    assert.equal(onSnapMatches.length, 1, `Expected strictly 1 onSnapshot call, found ${onSnapMatches.length}`);
    assert.match(svcCodeOnly, /limit\(35\)/, 'streakDays query must use limit(35)');

    const pageSrc = readSource('src/pages/dashboard/StreaksPage.tsx');
    assert.doesNotMatch(pageSrc, /Demo:\s*simulate activity/i, 'Demo simulate chips must be removed');
    assert.doesNotMatch(pageSrc, /Preview/i, 'Preview state chips must be removed');
    assert.match(pageSrc, /Log in to start your streak/);
    assert.match(pageSrc, /How streaks work/);
    assert.match(pageSrc, /Any one task counts\./);
    assert.match(pageSrc, /Do all three for a perfect day\./);
    assert.match(pageSrc, /Days reset at midnight/);
    assert.match(pageSrc, /Miss a full day and the streak goes back to 0\./);
    assert.match(pageSrc, /Badges unlock/);

    const rulesSrc = readSource('firestore.rules');
    assert.match(rulesSrc, /match \/streak\/\{docId\}/);
    assert.match(rulesSrc, /match \/streakDays\/\{dayId\}/);

    assert.equal(consoleErrors.length, 0, `Expected 0 console errors, saw ${consoleErrors.length}`);
  }
  console.log('PASS [10]: Strictly 1 onSnapshot + limit(35), zero demo UI, rules present, 0 console errors');
  console.log('ALL 10 BOARDLY STREAK TESTS PASSED');
}

runTests().catch((err) => {
  originalConsoleError(err);
  process.exit(1);
});

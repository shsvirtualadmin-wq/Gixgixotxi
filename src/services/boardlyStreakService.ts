import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { api } from '@/lib/api';

export type StreakTaskType = 'doubt' | 'mcq' | 'note';

export interface StreakMilestone {
  readonly days: number;
  readonly name: string;
  readonly color: string;
}

export const STREAK_MILESTONES: readonly StreakMilestone[] = [
  { days: 3, name: 'Genin Spark', color: '#f97316' },
  { days: 7, name: 'Haki Awakening', color: '#8b5cf6' },
  { days: 14, name: 'Shonen Resolve', color: '#0891b2' },
  { days: 30, name: 'Bankai Mode', color: '#2563eb' },
  { days: 60, name: 'Super Saiyan Streak', color: '#eab308' },
  { days: 100, name: 'Hokage Ring', color: '#14b8a6' },
  { days: 365, name: 'Pirate King', color: '#d71921' },
] as const;

export const STREAK_TASKS = [
  {
    key: 'doubt' as const,
    title: 'Answer a doubt',
    subtitle: 'Reply to a student in the comments',
    goal: 1,
  },
  {
    key: 'mcq' as const,
    title: 'Solve 5 MCQs',
    subtitle: 'Any subject counts',
    goal: 5,
  },
  {
    key: 'note' as const,
    title: 'Share a note',
    subtitle: 'Post a note or doubt to Commons',
    goal: 1,
  },
] as const;

export interface StreakStateDoc {
  current: number;
  best: number;
  lostStreak: number;
  lastActiveDay: string | null;
  tz: string;
  unlocked: number[];
  updatedAt?: unknown;
}

export interface StreakDayDoc {
  doubt: 0 | 1;
  mcq: number;
  note: 0 | 1;
  doneCount: number;
  doubtIds: string[];
  mcqIds: string[];
  noteIds: string[];
}

export interface StreakSnapshot {
  state: StreakStateDoc;
  days: Record<string, StreakDayDoc>;
  todayKey: string;
  tz: string;
  loading: boolean;
  summaryReady: boolean;
  readOnly?: boolean;
  historyStatus: 'loading' | 'ready' | 'unavailable';
  offline: boolean;
  syncPending?: boolean;
  error: string | null;
  lastEvent: StreakTrackEvent | null;
}

export interface StreakTrackEvent {
  id: number;
  type: StreakTaskType;
  itemId: string;
  streakIncreased: boolean;
  prevStreak: number;
  nextStreak: number;
  dayJustCounted: boolean;
  becamePerfectDay: boolean;
  taskJustCompleted: boolean;
  newlyUnlocked: StreakMilestone[];
}

export interface TrackStreakResult {
  tracked: boolean;
  reason?: string;
  queuedOffline?: boolean;
  state?: StreakStateDoc;
  day?: StreakDayDoc;
  newlyUnlocked?: StreakMilestone[];
}

interface PendingOfflineAction {
  type: StreakTaskType;
  itemId: string;
  dayKey: string;
  tz: string;
  ts: number;
}

const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const OFFLINE_QUEUE_PREFIX = 'boardly_streak_offline_q_v1_';
const TOASTED_BADGES_PREFIX = 'boardly_streak_toasted_v1_';
const MAX_RETRY_ATTEMPTS = 3;

// ============================================================================
// PURE DATE, TIMEZONE & CLOCK SANITY HELPERS
// ============================================================================

export const DEFAULT_STREAK_TIMEZONE = 'Asia/Karachi';

export function getDeviceTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (
      tz &&
      typeof tz === 'string' &&
      tz.length <= 64 &&
      tz.toUpperCase() !== 'UTC' &&
      tz.toUpperCase() !== 'ETC/UTC' &&
      tz.toUpperCase() !== 'GMT'
    ) {
      return tz;
    }
  } catch {
    // Fallback below
  }
  return DEFAULT_STREAK_TIMEZONE;
}

export function formatDayKeyInTz(date: Date, tz: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) {
      return `${y}-${m}-${d}`;
    }
  } catch {
    // Fallback to local calendar fields
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDayKeyToUtcMs(dayKey: string): number {
  if (!DAY_KEY_RE.test(dayKey)) return Number.NaN;
  const [y, m, d] = dayKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Calendar day difference: dayB - dayA (positive when dayB is after dayA). */
export function diffDayKeys(dayA: string, dayB: string): number {
  const msA = parseDayKeyToUtcMs(dayA);
  const msB = parseDayKeyToUtcMs(dayB);
  if (Number.isNaN(msA) || Number.isNaN(msB)) return 0;
  return Math.round((msB - msA) / 86_400_000);
}

export function addDaysToKey(dayKey: string, deltaDays: number): string {
  const ms = parseDayKeyToUtcMs(dayKey);
  if (Number.isNaN(ms)) return dayKey;
  const d = new Date(ms + deltaDays * 86_400_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function dayKeyToNoonLocalDate(dayKey: string): Date {
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

/**
 * Sanity check device clock against Firestore server timestamp.
 * If the device calendar day differs from the server calendar day by more than 1,
 * use the server's day.
 */
export function resolveEffectiveDayKey(
  deviceNow: Date,
  tz: string,
  serverNow: Date | null
): string {
  const deviceDay = formatDayKeyInTz(deviceNow, tz);
  if (!serverNow || Number.isNaN(serverNow.getTime())) {
    return deviceDay;
  }
  const serverDay = formatDayKeyInTz(serverNow, tz);
  if (Math.abs(diffDayKeys(deviceDay, serverDay)) > 1) {
    return serverDay;
  }
  return deviceDay;
}

function getSecondsUntilMidnightInTz(now: Date, tz: string): number {
  const safeTz = tz && tz.trim() ? tz.trim() : DEFAULT_STREAK_TIMEZONE;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: safeTz,
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(now);
    const hRaw = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const h = Number.isFinite(hRaw) ? hRaw % 24 : 0;
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    const s = Number(parts.find((p) => p.type === 'second')?.value ?? '0');
    if (Number.isFinite(m) && Number.isFinite(s)) {
      const elapsedSec = h * 3600 + m * 60 + s;
      return Math.max(1, 86_400 - elapsedSec);
    }
  } catch {
    // Fallback to UTC+5 (Asia/Karachi) arithmetic
  }
  const pktMs = now.getTime() + 5 * 3600 * 1000;
  const pktDate = new Date(pktMs);
  const elapsedSec =
    pktDate.getUTCHours() * 3600 + pktDate.getUTCMinutes() * 60 + pktDate.getUTCSeconds();
  return Math.max(1, 86_400 - elapsedSec);
}

export function msUntilNextLocalMidnight(
  now = new Date(),
  tz = DEFAULT_STREAK_TIMEZONE
): number {
  const remainingSec = getSecondsUntilMidnightInTz(now, tz);
  return Math.max(1000, remainingSec * 1000 + 250);
}

export function formatTimeLeftToday(
  now = new Date(),
  tz = DEFAULT_STREAK_TIMEZONE
): string {
  const remainingSec = getSecondsUntilMidnightInTz(now, tz);
  const mins = Math.max(0, Math.round(remainingSec / 60));
  const h = Math.floor(mins / 60);
  const m = String(mins % 60).padStart(2, '0');
  return `${h}h ${m}m left today`;
}

/**
 * Hydrates a StreakStateDoc from legacy fields on users/{uid} when
 * users/{uid}/streak/state does not exist yet so existing students never see "no streak".
 */
export function hydrateLegacyStreakState(
  rawUserDoc: Record<string, unknown> | null | undefined,
  tz = DEFAULT_STREAK_TIMEZONE
): StreakStateDoc | null {
  if (!rawUserDoc || typeof rawUserDoc !== 'object') return null;
  const legacyCurrent = Math.max(
    0,
    Math.floor(Number(rawUserDoc.currentStreak ?? rawUserDoc.streak ?? 0) || 0)
  );
  const legacyBest = Math.max(
    legacyCurrent,
    Math.floor(Number(rawUserDoc.longestStreak ?? rawUserDoc.bestStreak ?? 0) || 0)
  );
  if (legacyCurrent === 0 && legacyBest === 0) return null;

  const rawDateCandidate = rawUserDoc.lastActiveDay ?? rawUserDoc.lastStudyDate;
  let lastActiveDay: string | null = null;
  if (typeof rawDateCandidate === 'string') {
    const trimmed = rawDateCandidate.trim();
    if (DAY_KEY_RE.test(trimmed)) {
      lastActiveDay = trimmed;
    } else {
      const parsedMs = Date.parse(trimmed);
      if (!Number.isNaN(parsedMs)) {
        lastActiveDay = formatDayKeyInTz(new Date(parsedMs), tz);
      }
    }
  } else if (rawDateCandidate && typeof rawDateCandidate === 'object') {
    const tsMs = extractTimestampMs(rawDateCandidate);
    if (tsMs !== null) {
      lastActiveDay = formatDayKeyInTz(new Date(tsMs), tz);
    }
  }

  return normalizeStateDoc(
    {
      current: legacyCurrent,
      best: legacyBest,
      lostStreak: 0,
      lastActiveDay,
      tz,
      unlocked: STREAK_MILESTONES.filter((m) => m.days <= legacyBest).map((m) => m.days),
    },
    tz
  );
}

// ============================================================================
// PURE STREAK STATE MACHINE (100% DETERMINISTIC & UNIT-TESTABLE)
// ============================================================================

export function createEmptyState(tz = getDeviceTimezone()): StreakStateDoc {
  return {
    current: 0,
    best: 0,
    lostStreak: 0,
    lastActiveDay: null,
    tz,
    unlocked: [],
  };
}

export function createEmptyDayDoc(): StreakDayDoc {
  return {
    doubt: 0,
    mcq: 0,
    note: 0,
    doneCount: 0,
    doubtIds: [],
    mcqIds: [],
    noteIds: [],
  };
}

export function computeDoneCount(day: Pick<StreakDayDoc, 'doubt' | 'mcq' | 'note'>): number {
  return (day.doubt >= 1 ? 1 : 0) + (day.mcq >= 5 ? 1 : 0) + (day.note >= 1 ? 1 : 0);
}

export function normalizeStateDoc(raw: unknown, fallbackTz: string): StreakStateDoc {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const current = Math.max(0, Math.floor(Number(d.current) || 0));
  const best = Math.max(current, Math.floor(Number(d.best) || 0));
  const lostStreak = Math.max(0, Math.floor(Number(d.lostStreak) || 0));
  const rawLast = typeof d.lastActiveDay === 'string' && DAY_KEY_RE.test(d.lastActiveDay)
    ? d.lastActiveDay
    : null;
  const tz = typeof d.tz === 'string' && d.tz.trim().length > 0 && d.tz.length <= 64
    ? d.tz.trim()
    : fallbackTz;
  const validMilestoneDays = new Set<number>(STREAK_MILESTONES.map((m) => m.days));
  const unlocked = Array.isArray(d.unlocked)
    ? Array.from(
        new Set(
          d.unlocked
            .map((v) => Number(v))
            .filter((n) => Number.isInteger(n) && validMilestoneDays.has(n))
        )
      ).sort((a, b) => a - b)
    : [];

  return {
    current,
    best,
    lostStreak,
    lastActiveDay: rawLast,
    tz,
    unlocked,
    updatedAt: d.updatedAt,
  };
}

export function normalizeDayDoc(raw: unknown): StreakDayDoc {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const doubtIds = Array.isArray(d.doubtIds)
    ? Array.from(new Set(d.doubtIds.map((x) => String(x)).filter(Boolean))).slice(0, 50)
    : [];
  const mcqIds = Array.isArray(d.mcqIds)
    ? Array.from(new Set(d.mcqIds.map((x) => String(x)).filter(Boolean))).slice(0, 50)
    : [];
  const noteIds = Array.isArray(d.noteIds)
    ? Array.from(new Set(d.noteIds.map((x) => String(x)).filter(Boolean))).slice(0, 50)
    : [];

  const doubt: 0 | 1 = Number(d.doubt) >= 1 || doubtIds.length >= 1 ? 1 : 0;
  const note: 0 | 1 = Number(d.note) >= 1 || noteIds.length >= 1 ? 1 : 0;
  const mcq = Math.max(0, Math.min(5, Math.max(Math.floor(Number(d.mcq) || 0), Math.min(5, mcqIds.length))));
  const doneCount = computeDoneCount({ doubt, mcq, note });

  return {
    doubt,
    mcq,
    note,
    doneCount,
    doubtIds,
    mcqIds,
    noteIds,
  };
}

/**
 * Reconcile a user's streak state against today's calendar day.
 * If lastActiveDay is older than yesterday (gap >= 2), current resets to 0
 * and the previous streak length is preserved as lostStreak. Best is never lowered.
 */
export function reconcileStreakState(
  state: StreakStateDoc,
  todayKey: string
): { state: StreakStateDoc; didReset: boolean } {
  const bestSafe = Math.max(state.best, state.current);
  if (!state.lastActiveDay) {
    return {
      state: {
        ...state,
        current: 0,
        best: bestSafe,
      },
      didReset: false,
    };
  }

  const gap = diffDayKeys(state.lastActiveDay, todayKey);
  if (gap >= 2) {
    if (state.current > 0) {
      return {
        state: {
          ...state,
          current: 0,
          best: bestSafe,
          lostStreak: state.current,
        },
        didReset: true,
      };
    }
    return {
      state: {
        ...state,
        current: 0,
        best: bestSafe,
      },
      didReset: false,
    };
  }

  return {
    state: {
      ...state,
      best: bestSafe,
    },
    didReset: false,
  };
}

export interface ApplyActionResult {
  changed: boolean;
  reason?: string;
  nextState: StreakStateDoc;
  nextDay: StreakDayDoc;
  streakIncreased: boolean;
  prevStreak: number;
  dayJustCounted: boolean;
  becamePerfectDay: boolean;
  taskJustCompleted: boolean;
  newlyUnlocked: StreakMilestone[];
}

/**
 * Pure transition for tracking a single streak activity (doubt, mcq, or note).
 * Strictly idempotent by itemId within the day's ID arrays.
 */
export function applyStreakAction(
  currentState: StreakStateDoc,
  currentDay: StreakDayDoc,
  type: StreakTaskType,
  itemId: string,
  todayKey: string,
  tz: string
): ApplyActionResult {
  const cleanId = String(itemId || '').trim();
  const { state: reconciled } = reconcileStreakState(currentState, todayKey);
  const prevStreak = reconciled.current;

  if (!cleanId) {
    return {
      changed: false,
      reason: 'empty_item_id',
      nextState: reconciled,
      nextDay: currentDay,
      streakIncreased: false,
      prevStreak,
      dayJustCounted: false,
      becamePerfectDay: false,
      taskJustCompleted: false,
      newlyUnlocked: [],
    };
  }

  const nextDay: StreakDayDoc = {
    doubt: currentDay.doubt,
    mcq: currentDay.mcq,
    note: currentDay.note,
    doneCount: currentDay.doneCount,
    doubtIds: [...currentDay.doubtIds],
    mcqIds: [...currentDay.mcqIds],
    noteIds: [...currentDay.noteIds],
  };

  const prevDoneCount = computeDoneCount(currentDay);
  let taskJustCompleted = false;

  if (type === 'doubt') {
    if (nextDay.doubtIds.includes(cleanId) || nextDay.doubt >= 1) {
      return {
        changed: false,
        reason: nextDay.doubtIds.includes(cleanId) ? 'duplicate' : 'already_completed',
        nextState: reconciled,
        nextDay: currentDay,
        streakIncreased: false,
        prevStreak,
        dayJustCounted: false,
        becamePerfectDay: false,
        taskJustCompleted: false,
        newlyUnlocked: [],
      };
    }
    nextDay.doubtIds.push(cleanId);
    nextDay.doubt = 1;
    taskJustCompleted = true;
  } else if (type === 'note') {
    if (nextDay.noteIds.includes(cleanId) || nextDay.note >= 1) {
      return {
        changed: false,
        reason: nextDay.noteIds.includes(cleanId) ? 'duplicate' : 'already_completed',
        nextState: reconciled,
        nextDay: currentDay,
        streakIncreased: false,
        prevStreak,
        dayJustCounted: false,
        becamePerfectDay: false,
        taskJustCompleted: false,
        newlyUnlocked: [],
      };
    }
    nextDay.noteIds.push(cleanId);
    nextDay.note = 1;
    taskJustCompleted = true;
  } else {
    // mcq: each unique MCQ counts once, up to 5 per day
    if (nextDay.mcqIds.includes(cleanId) || nextDay.mcq >= 5) {
      return {
        changed: false,
        reason: nextDay.mcqIds.includes(cleanId) ? 'duplicate' : 'already_completed',
        nextState: reconciled,
        nextDay: currentDay,
        streakIncreased: false,
        prevStreak,
        dayJustCounted: false,
        becamePerfectDay: false,
        taskJustCompleted: false,
        newlyUnlocked: [],
      };
    }
    nextDay.mcqIds.push(cleanId);
    nextDay.mcq = Math.min(5, nextDay.mcq + 1);
    taskJustCompleted = nextDay.mcq === 5 && currentDay.mcq < 5;
  }

  nextDay.doneCount = computeDoneCount(nextDay);
  const dayJustCounted = prevDoneCount === 0 && nextDay.doneCount >= 1;
  const becamePerfectDay = prevDoneCount < 3 && nextDay.doneCount === 3;

  let nextCurrent = reconciled.current;
  let nextBest = reconciled.best;
  let nextLostStreak = reconciled.lostStreak;
  let nextLastActiveDay = reconciled.lastActiveDay;
  const unlockedSet = new Set<number>(reconciled.unlocked);
  const newlyUnlocked: StreakMilestone[] = [];
  let streakIncreased = false;

  if (nextDay.doneCount >= 1 && reconciled.lastActiveDay !== todayKey) {
    nextCurrent = reconciled.current + 1;
    nextBest = Math.max(reconciled.best, nextCurrent);
    nextLostStreak = 0;
    nextLastActiveDay = todayKey;
    streakIncreased = true;

    for (const m of STREAK_MILESTONES) {
      if (m.days <= nextCurrent && !unlockedSet.has(m.days)) {
        unlockedSet.add(m.days);
        newlyUnlocked.push(m);
      }
    }
  }

  const nextState: StreakStateDoc = {
    current: nextCurrent,
    best: nextBest,
    lostStreak: nextLostStreak,
    lastActiveDay: nextLastActiveDay,
    tz: tz || reconciled.tz,
    unlocked: Array.from(unlockedSet).sort((a, b) => a - b),
  };

  return {
    changed: true,
    nextState,
    nextDay,
    streakIncreased,
    prevStreak,
    dayJustCounted,
    becamePerfectDay,
    taskJustCompleted,
    newlyUnlocked,
  };
}

/**
 * Pure transition for applying multiple unique itemIds in a single atomic batch
 * (e.g. when submitting a test with 5+ answered MCQs).
 */
export function applyStreakActionsBatch(
  currentState: StreakStateDoc,
  currentDay: StreakDayDoc,
  type: StreakTaskType,
  itemIds: string[],
  todayKey: string,
  tz: string
): ApplyActionResult {
  const cleaned = Array.from(
    new Set(itemIds.map((id) => String(id || '').trim()).filter(Boolean))
  );
  if (cleaned.length === 0) {
    const { state: reconciled } = reconcileStreakState(currentState, todayKey);
    return {
      changed: false,
      reason: 'empty_item_id',
      nextState: reconciled,
      nextDay: currentDay,
      streakIncreased: false,
      prevStreak: reconciled.current,
      dayJustCounted: false,
      becamePerfectDay: false,
      taskJustCompleted: false,
      newlyUnlocked: [],
    };
  }

  let state = currentState;
  let day = currentDay;
  let anyChanged = false;
  let lastReason: string | undefined;
  let streakIncreased = false;
  let dayJustCounted = false;
  let becamePerfectDay = false;
  let taskJustCompleted = false;
  const newlyUnlocked: StreakMilestone[] = [];
  const { state: initialReconciled } = reconcileStreakState(currentState, todayKey);
  const prevStreak = initialReconciled.current;

  for (const id of cleaned) {
    const step = applyStreakAction(state, day, type, id, todayKey, tz);
    if (step.changed) {
      anyChanged = true;
      state = step.nextState;
      day = step.nextDay;
      if (step.streakIncreased) streakIncreased = true;
      if (step.dayJustCounted) dayJustCounted = true;
      if (step.becamePerfectDay) becamePerfectDay = true;
      if (step.taskJustCompleted) taskJustCompleted = true;
      if (step.newlyUnlocked.length > 0) newlyUnlocked.push(...step.newlyUnlocked);
    } else {
      lastReason = step.reason;
    }
  }

  return {
    changed: anyChanged,
    reason: anyChanged ? undefined : lastReason || 'already_completed',
    nextState: anyChanged ? state : initialReconciled,
    nextDay: day,
    streakIncreased,
    prevStreak,
    dayJustCounted,
    becamePerfectDay,
    taskJustCompleted,
    newlyUnlocked,
  };
}

// ============================================================================
// TOASTED BADGE DEDUPLICATION (SHOW ONCE PER BADGE FOREVER)
// ============================================================================

export function getToastedBadgeDays(uid: string): Set<number> {
  if (typeof window === 'undefined' || !window.localStorage || !uid) return new Set();
  try {
    const raw = window.localStorage.getItem(`${TOASTED_BADGES_PREFIX}${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.map(Number).filter(Number.isFinite));
  } catch {
    return new Set();
  }
}

export function markBadgeDaysToasted(uid: string, days: number[]): void {
  if (typeof window === 'undefined' || !window.localStorage || !uid || !days.length) return;
  try {
    const existing = getToastedBadgeDays(uid);
    days.forEach((d) => existing.add(d));
    window.localStorage.setItem(
      `${TOASTED_BADGES_PREFIX}${uid}`,
      JSON.stringify(Array.from(existing).sort((a, b) => a - b))
    );
  } catch {
    // Non-fatal
  }
}

function unmarkBadgeDaysToasted(uid: string, days: number[]): void {
  if (typeof window === 'undefined' || !window.localStorage || !uid || !days.length) return;
  try {
    const existing = getToastedBadgeDays(uid);
    days.forEach((d) => existing.delete(d));
    window.localStorage.setItem(
      `${TOASTED_BADGES_PREFIX}${uid}`,
      JSON.stringify(Array.from(existing).sort((a, b) => a - b))
    );
  } catch {
    // Non-fatal
  }
}

// ============================================================================
// OFFLINE ACTION QUEUE (SYNCS WHEN BACK ONLINE)
// ============================================================================

function loadOfflineQueue(uid: string): PendingOfflineAction[] {
  if (typeof window === 'undefined' || !window.localStorage || !uid) return [];
  try {
    const raw = window.localStorage.getItem(`${OFFLINE_QUEUE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingOfflineAction[]) : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(uid: string, queue: PendingOfflineAction[]): void {
  if (typeof window === 'undefined' || !window.localStorage || !uid) return;
  try {
    if (queue.length === 0) {
      window.localStorage.removeItem(`${OFFLINE_QUEUE_PREFIX}${uid}`);
    } else {
      window.localStorage.setItem(`${OFFLINE_QUEUE_PREFIX}${uid}`, JSON.stringify(queue.slice(-50)));
    }
  } catch {
    // Non-fatal
  }
}

function enqueueOfflineAction(uid: string, action: PendingOfflineAction): void {
  const q = loadOfflineQueue(uid);
  const exists = q.some(
    (entry) =>
      entry.type === action.type &&
      entry.itemId === action.itemId &&
      entry.dayKey === action.dayKey
  );
  if (!exists) {
    q.push(action);
    saveOfflineQueue(uid, q);
  }
}

// ============================================================================
// SINGLE SHARED REAL-TIME STORE PER USER
// Strictly 1 onSnapshot (state doc) + 1 limit(35) query (streakDays)
// ============================================================================

interface ActiveUserStore {
  uid: string;
  snapshot: StreakSnapshot;
  confirmedState: StreakStateDoc;
  confirmedDays: Record<string, StreakDayDoc>;
  serverOffsetMs: number | null;
  lastServerUpdatedMs: number | null;
  listeners: Set<(snap: StreakSnapshot) => void>;
  unsubState: Unsubscribe | null;
  midnightTimer: number | null;
  cleanupEvents: (() => void) | null;
  trackQueue: Promise<void>;
  eventSeq: number;
  hasInitialStateLoaded: boolean;
  reconcileWriteAttemptedForDay: string | null;
}

const activeStores = new Map<string, ActiveUserStore>();

function getEstimatedServerNow(store: ActiveUserStore | undefined): Date | null {
  if (!store || store.serverOffsetMs === null) return null;
  return new Date(Date.now() + store.serverOffsetMs);
}

function getEffectiveTodayForStore(store?: ActiveUserStore): { todayKey: string; tz: string } {
  const storedTz = store?.confirmedState?.tz;
  const tz =
    storedTz &&
    storedTz.toUpperCase() !== 'UTC' &&
    storedTz.toUpperCase() !== 'ETC/UTC'
      ? storedTz
      : DEFAULT_STREAK_TIMEZONE;
  const todayKey = resolveEffectiveDayKey(new Date(), tz, getEstimatedServerNow(store));
  return { todayKey, tz };
}

function refreshConnectivity(store: ActiveUserStore): void {
  const offline = isBrowserOffline();
  if (store.snapshot.offline !== offline) {
    store.snapshot = { ...store.snapshot, offline };
  }
}

function emitStore(store: ActiveUserStore): void {
  // A failed write says nothing about device connectivity.
  refreshConnectivity(store);
  const snap = store.snapshot;
  store.listeners.forEach((fn) => {
    try {
      fn(snap);
    } catch {
      // Never break sibling subscribers
    }
  });
}

function extractTimestampMs(ts: unknown): number | null {
  if (!ts || typeof ts !== 'object') return null;
  const maybe = ts as Partial<Timestamp>;
  if (typeof maybe.toMillis === 'function') {
    const ms = maybe.toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

async function fetchLast35Days(uid: string): Promise<Record<string, StreakDayDoc>> {
  const daysRef = collection(db, 'users', uid, 'streakDays');
  const q = query(daysRef, orderBy(documentId(), 'desc'), limit(35));
  const snap = await getDocs(q);
  const out: Record<string, StreakDayDoc> = {};
  snap.forEach((docSnap) => {
    if (DAY_KEY_RE.test(docSnap.id)) {
      out[docSnap.id] = normalizeDayDoc(docSnap.data());
    }
  });
  return out;
}

async function persistReconciledResetIfNeeded(
  store: ActiveUserStore,
  reconciled: StreakStateDoc,
  todayKey: string
): Promise<void> {
  if (isBrowserOffline()) return;
  if (store.reconcileWriteAttemptedForDay === todayKey) return;
  store.reconcileWriteAttemptedForDay = todayKey;

  try {
    const stateRef = doc(db, 'users', store.uid, 'streak', 'state');
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(stateRef);
      if (!snap.exists()) return;
      const current = normalizeStateDoc(snap.data(), reconciled.tz);
      const { state: next, didReset } = reconcileStreakState(current, todayKey);
      if (!didReset) return;
      tx.set(stateRef, {
        current: next.current,
        best: next.best,
        lostStreak: next.lostStreak,
        lastActiveDay: next.lastActiveDay,
        tz: next.tz,
        unlocked: next.unlocked,
        updatedAt: serverTimestamp(),
      });
    });
  } catch {
    // Non-fatal: UI already displays reconciled state locally
  }
}

function refreshDayRollover(store: ActiveUserStore): void {
  const { todayKey, tz } = getEffectiveTodayForStore(store);
  const { state: reconciled, didReset } = reconcileStreakState(store.confirmedState, todayKey);
  const dayChanged = store.snapshot.todayKey !== todayKey || store.snapshot.tz !== tz;

  if (dayChanged || didReset) {
    store.snapshot = {
      ...store.snapshot,
      state: reconciled,
      todayKey,
      tz,
    };
    emitStore(store);

    if (didReset && !store.snapshot.readOnly) {
      void persistReconciledResetIfNeeded(store, reconciled, todayKey);
    }
    if (dayChanged && !store.snapshot.readOnly) {
      void fetchLast35Days(store.uid)
        .then((days) => {
          store.confirmedDays = days;
          store.snapshot = {
            ...store.snapshot,
            days: { ...days },
          };
          emitStore(store);
        })
        .catch(() => {});
    }
  }
}

function scheduleMidnightTimer(store: ActiveUserStore): void {
  if (typeof window === 'undefined') return;
  if (store.midnightTimer !== null) {
    window.clearTimeout(store.midnightTimer);
  }
  store.midnightTimer = window.setTimeout(() => {
    store.midnightTimer = null;
    refreshDayRollover(store);
    scheduleMidnightTimer(store);
  }, msUntilNextLocalMidnight(new Date(), store.snapshot.tz));
}

function ensureStore(uid: string): ActiveUserStore {
  const existing = activeStores.get(uid);
  if (existing) return existing;

  const tz = getDeviceTimezone();
  const todayKey = formatDayKeyInTz(new Date(), tz);
  const empty = createEmptyState(tz);

  const store: ActiveUserStore = {
    uid,
    snapshot: {
      state: empty,
      days: {},
      todayKey,
      tz,
      loading: true,
      summaryReady: false,
      historyStatus: 'loading',
      offline: isBrowserOffline(),
      error: null,
      lastEvent: null,
    },
    confirmedState: empty,
    confirmedDays: {},
    serverOffsetMs: null,
    lastServerUpdatedMs: null,
    listeners: new Set(),
    unsubState: null,
    midnightTimer: null,
    cleanupEvents: null,
    trackQueue: Promise.resolve(),
    eventSeq: 0,
    hasInitialStateLoaded: false,
    reconcileWriteAttemptedForDay: null,
  };

  activeStores.set(uid, store);
  return store;
}

function formatFriendlyStreakError(err: unknown, path: string): string {
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  console.error(`[BoardlyStreak] Firestore error at path "${path}":`, err);
  if (code === 'permission-denied') {
    return 'Boardly couldn’t sync your streak. Tap Retry to reconnect.';
  }
  if (code === 'unavailable' || code === 'deadline-exceeded') {
    return 'Connection timed out while loading your streak. Tap Retry to try again.';
  }
  return 'Could not load your streak right now. Tap Retry to try again.';
}

async function waitForStreakAuthReady(uid: string): Promise<boolean> {
  if (auth.currentUser?.uid === uid) return true;
  if (typeof auth.authStateReady === 'function') {
    try {
      await auth.authStateReady();
    } catch {
      // fall through to currentUser check
    }
  }
  return auth.currentUser?.uid === uid;
}

async function refreshStreakSession(uid: string): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) return false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      user.getIdToken(true),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Streak session refresh timed out')), 5000);
      }),
    ]);
    return auth.currentUser?.uid === uid;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

function startStoreSync(store: ActiveUserStore, refreshSession = false): void {
  if (store.unsubState) return;
  const uid = store.uid;
  let cancelled = false;
  let innerUnsub: Unsubscribe | null = null;

  store.unsubState = () => {
    cancelled = true;
    if (innerUnsub) {
      innerUnsub();
      innerUnsub = null;
    }
  };

  void (async () => {
    const daysPath = `users/${uid}/streakDays`;
    const statePath = `users/${uid}/streak/state`;
    let fallbackStarted = false;
    const showUnavailable = (err: unknown) => {
      const offline = isBrowserOffline();
      store.snapshot = {
        ...store.snapshot,
        loading: false,
        offline,
        error: offline ? null : formatFriendlyStreakError(err, statePath),
      };
      emitStore(store);
    };
    const readSavedSnapshot = async () => {
      if (fallbackStarted) return;
      fallbackStarted = true;
      try {
        const fallback = await api.get<{
          state: Record<string, unknown> | null;
          legacy: Record<string, unknown> | null;
          days: Record<string, Record<string, unknown>> | null;
        }>('/api/streak-snapshot', { requireAuth: true, timeoutMs: 8000 });
        if (cancelled || auth.currentUser?.uid !== uid || (store.snapshot.summaryReady && !store.snapshot.readOnly)) return;
        if (!fallback || !('state' in fallback) || !('legacy' in fallback) || !('days' in fallback)) {
          throw new Error('Streak snapshot unavailable');
        }
        const { todayKey, tz } = getEffectiveTodayForStore(store);
        const rawState = fallback.state !== null ? normalizeStateDoc(fallback.state, tz)
          : hydrateLegacyStreakState(fallback.legacy, tz) || createEmptyState(tz);
        const { state } = reconcileStreakState(rawState, todayKey);
        const days = fallback.days === null ? store.confirmedDays : Object.fromEntries(
          Object.entries(fallback.days).filter(([key]) => DAY_KEY_RE.test(key))
            .map(([key, day]) => [key, normalizeDayDoc(day)]),
        );
        store.confirmedState = state;
        store.confirmedDays = days;
        store.hasInitialStateLoaded = true;
        if (state.unlocked.length) markBadgeDaysToasted(uid, state.unlocked);
        store.snapshot = {
          ...store.snapshot,
          todayKey, tz, state, days: { ...days }, summaryReady: true, readOnly: true,
          historyStatus: fallback.days !== null || store.snapshot.historyStatus === 'ready' ? 'ready' : 'unavailable',
          loading: false, offline: isBrowserOffline(), error: null,
        };
        emitStore(store);
      } catch (err) {
        if (!cancelled && auth.currentUser?.uid === uid && !store.snapshot.summaryReady) showUnavailable(err);
      }
    };
    const authReady = await waitForStreakAuthReady(uid);
    if (cancelled) return;

    if (authReady && refreshSession && !(await refreshStreakSession(uid))) {
      if (!cancelled && !isBrowserOffline() && auth.currentUser?.uid === uid) {
        // A failed token refresh need not invalidate an existing token. The API
        // independently verifies it and returns nothing if it can't authenticate.
        await readSavedSnapshot();
      }
      return;
    }
    if (!authReady) {
      if (cancelled) return;
      store.snapshot = {
        ...store.snapshot,
        loading: false,
        offline: isBrowserOffline(),
        error: 'Session is still connecting. Tap Retry to load your streak.',
      };
      emitStore(store);
      return;
    }

    if (cancelled || auth.currentUser?.uid !== uid) return;

    // 1. Fetch last 35 streakDays docs (single limit(35) query)
    void fetchLast35Days(uid)
      .then((days) => {
        if (cancelled || fallbackStarted) return;
        store.confirmedDays = days;
        // Apply any queued offline actions optimistically on top of fetched days
        const mergedDays = { ...days };
        const pending = loadOfflineQueue(uid);
        let stateOverlay = store.confirmedState;
        for (const act of pending) {
          const baseDay = mergedDays[act.dayKey] || createEmptyDayDoc();
          const res = applyStreakAction(stateOverlay, baseDay, act.type, act.itemId, act.dayKey, act.tz);
          if (res.changed) {
            mergedDays[act.dayKey] = res.nextDay;
            stateOverlay = res.nextState;
          }
        }
        store.snapshot = {
          ...store.snapshot,
          days: mergedDays,
          historyStatus: 'ready',
          loading: !store.snapshot.summaryReady && !store.snapshot.error,
          ...(pending.length > 0 ? { state: stateOverlay } : {}),
        };
        emitStore(store);
      })
      .catch((err) => {
        if (cancelled || fallbackStarted) return;
        if (!isBrowserOffline()) formatFriendlyStreakError(err, daysPath);
        store.snapshot = {
          ...store.snapshot,
          // Keep previously loaded history if a background refresh fails.
          historyStatus: store.snapshot.historyStatus === 'ready' ? 'ready' : 'unavailable',
          loading: !store.snapshot.summaryReady && !store.snapshot.error,
        };
        emitStore(store);
      });

    // 2. Attach single onSnapshot listener to users/{uid}/streak/state
    const stateRef = doc(db, 'users', uid, 'streak', 'state');
    let stateRevision = 0;
    let refreshedAfterDenial = refreshSession;
    innerUnsub = onSnapshot(
      stateRef,
      { includeMetadataChanges: true },
      (docSnap) => {
        if (cancelled) return;
        const revision = ++stateRevision;
        const fromCache = docSnap.metadata.fromCache;
        const hasPendingWrites = docSnap.metadata.hasPendingWrites;
        const raw = docSnap.exists() ? docSnap.data() : null;

        // Update server clock offset whenever we receive a server-confirmed Timestamp
        if (!hasPendingWrites && !fromCache && raw?.updatedAt) {
          const serverMs = extractTimestampMs(raw.updatedAt);
          if (serverMs !== null) {
            const prevServerMs = store.lastServerUpdatedMs;
            const nowMs = Date.now();
            if (prevServerMs !== null && serverMs !== prevServerMs) {
              store.serverOffsetMs = serverMs - nowMs;
              void fetchLast35Days(uid)
                .then((days) => {
                  if (cancelled) return;
                  store.confirmedDays = days;
                  store.snapshot = {
                    ...store.snapshot,
                    days: { ...days },
                  };
                  emitStore(store);
                })
                .catch((refreshErr) => {
                  console.error(`[BoardlyStreak] Refresh failed at path "${daysPath}":`, refreshErr);
                });
            } else if (store.serverOffsetMs === null && Math.abs(serverMs - nowMs) > 36 * 3600 * 1000) {
              if (serverMs > nowMs) {
                store.serverOffsetMs = serverMs - nowMs;
              }
            }
            store.lastServerUpdatedMs = serverMs;
          }
        }

        const { todayKey, tz } = getEffectiveTodayForStore(store);
        const applyResolvedState = (parsed: StreakStateDoc) => {
          const { state: reconciled, didReset } = reconcileStreakState(parsed, todayKey);

          if (!store.hasInitialStateLoaded) {
            store.hasInitialStateLoaded = true;
            if (reconciled.unlocked.length > 0) {
              markBadgeDaysToasted(uid, reconciled.unlocked);
            }
          } else {
            const toasted = getToastedBadgeDays(uid);
            const freshUnlocked = STREAK_MILESTONES.filter(
              (m) => reconciled.unlocked.includes(m.days) && !toasted.has(m.days)
            );
            if (freshUnlocked.length > 0) {
              markBadgeDaysToasted(
                uid,
                freshUnlocked.map((m) => m.days)
              );
              store.eventSeq += 1;
              store.snapshot = {
                ...store.snapshot,
                lastEvent: {
                  id: store.eventSeq,
                  type: 'mcq',
                  itemId: 'sync',
                  streakIncreased: reconciled.current > store.confirmedState.current,
                  prevStreak: store.confirmedState.current,
                  nextStreak: reconciled.current,
                  dayJustCounted: false,
                  becamePerfectDay: false,
                  taskJustCompleted: false,
                  newlyUnlocked: freshUnlocked,
                },
              };
            }
          }

          store.confirmedState = reconciled;

          // The streak total and badges come from the state document, not the
          // history query. Publish them even on a slow calendar read.
          store.snapshot = {
            ...store.snapshot,
            state: reconciled,
            todayKey,
            tz,
            summaryReady: true,
            readOnly: false,
            loading: store.snapshot.historyStatus === 'loading',
            offline: isBrowserOffline(),
            error: null,
          };
          emitStore(store);

          if (didReset && docSnap.exists() && !hasPendingWrites) {
            void persistReconciledResetIfNeeded(store, reconciled, todayKey);
          }
        };

        if (raw) {
          applyResolvedState(normalizeStateDoc(raw, tz));
        } else if (!fromCache) {
          // A cache miss is not proof of zero saved activity. Only hydrate
          // after the server confirms the dedicated state document is absent.
          // One-time read-only hydration from legacy users/{uid} streak fields when streak/state doc does not exist yet
          void getDocFromServer(doc(db, 'users', uid))
            .then((userSnap) => {
              if (cancelled || revision !== stateRevision) return;
              const legacy = userSnap.exists()
                ? hydrateLegacyStreakState(userSnap.data() as Record<string, unknown>, tz)
                : null;
              applyResolvedState(legacy || createEmptyState(tz));
            })
            .catch((err) => {
              if (cancelled || revision !== stateRevision) return;
              if (!isBrowserOffline() && auth.currentUser?.uid === uid) void readSavedSnapshot();
              else showUnavailable(err);
            });
        } else if (isBrowserOffline() && !store.snapshot.summaryReady) {
          store.snapshot = { ...store.snapshot, offline: true, loading: false };
          emitStore(store);
        }
      },
      (err) => {
        if (cancelled) return;
        const offline = isBrowserOffline();
        if (!offline && !refreshedAfterDenial && err.code === 'permission-denied'
          && auth.currentUser?.uid === uid) {
          refreshedAfterDenial = true;
          // The listener is terminated by Firestore. Reattach once with a
          // refreshed owner session; a persistent denial is shown to the user.
          queueMicrotask(() => {
            if (cancelled || !store.listeners.size) return;
            stopStoreSync(store);
            startStoreSync(store, true);
          });
          return;
        }
        if (!offline && auth.currentUser?.uid === uid) {
          void readSavedSnapshot();
        } else {
          showUnavailable(err);
        }
      }
    );

    // 3. Midnight timer + visibilitychange + focus + online/offline sync listeners
    scheduleMidnightTimer(store);

    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const resume = () => {
        if (store.snapshot.offline !== isBrowserOffline()) emitStore(store);
        if (!isBrowserOffline()) void flushOfflineQueue(uid);
        refreshDayRollover(store);
        scheduleMidnightTimer(store);
      };
      const onVisibility = () => {
        if (document.visibilityState === 'visible') resume();
      };
      const onFocus = resume;
      const onOnline = () => {
        emitStore(store);
        void flushOfflineQueue(uid);
      };
      const onOffline = () => emitStore(store);

      window.addEventListener('pageshow', resume);
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('focus', onFocus);
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);

      store.cleanupEvents = () => {
        window.removeEventListener('pageshow', resume);
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('focus', onFocus);
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      };
    }

    if (!isBrowserOffline()) {
      void flushOfflineQueue(uid);
    }
  })();
}

function stopStoreSync(store: ActiveUserStore): void {
  if (store.unsubState) {
    store.unsubState();
    store.unsubState = null;
  }
  if (store.midnightTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(store.midnightTimer);
    store.midnightTimer = null;
  }
  if (store.cleanupEvents) {
    store.cleanupEvents();
    store.cleanupEvents = null;
  }
}

/**
 * Subscribe to the user's live streak state + last 35 days.
 * Keeps strictly ONE Firestore onSnapshot listener and ONE limit(35) query per uid.
 */
export function subscribeUserStreak(
  uid: string,
  listener: (snap: StreakSnapshot) => void
): () => void {
  const store = ensureStore(uid);
  store.snapshot = { ...store.snapshot, syncPending: loadOfflineQueue(uid).length > 0 };
  refreshConnectivity(store);
  store.listeners.add(listener);
  listener(store.snapshot);
  startStoreSync(store);

  return () => {
    store.listeners.delete(listener);
    if (store.listeners.size === 0) {
      stopStoreSync(store);
    }
  };
}

export function retryUserStreakLoad(uid: string): void {
  const store = ensureStore(uid);
  stopStoreSync(store);
  store.snapshot = {
    ...store.snapshot,
    loading: !store.snapshot.summaryReady || store.snapshot.historyStatus !== 'ready',
    historyStatus: store.snapshot.historyStatus === 'ready' ? 'ready' : 'loading',
    error: null,
  };
  emitStore(store);
  startStoreSync(store, !isBrowserOffline());
}

// ============================================================================
// TRANSACTIONAL TRACKING WITH OPTIMISTIC UI, RETRY BACKOFF & OFFLINE SYNC
// ============================================================================

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isNetworkOrOfflineError(err: unknown): boolean {
  if (isBrowserOffline()) return true;
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  const msg = String((err as { message?: string })?.message || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('client is offline')
  );
}

async function commitActionTransaction(
  uid: string,
  type: StreakTaskType,
  itemIds: string | string[],
  dayKey: string,
  tz: string,
  store?: ActiveUserStore
): Promise<ApplyActionResult> {
  const stateRef = doc(db, 'users', uid, 'streak', 'state');
  const dayRef = doc(db, 'users', uid, 'streakDays', dayKey);
  const idList = Array.isArray(itemIds) ? itemIds : [itemIds];

  return runTransaction(db, async (tx) => {
    const [stateSnap, daySnap] = await Promise.all([tx.get(stateRef), tx.get(dayRef)]);

    const rawState = stateSnap.exists() ? stateSnap.data() : null;
    // Sanity-check effective day if confirmed server timestamp exists
    let effectiveDayKey = dayKey;
    if (rawState?.updatedAt) {
      const serverMs = extractTimestampMs(rawState.updatedAt);
      if (serverMs !== null) {
        if (store && store.serverOffsetMs !== null) {
          effectiveDayKey = resolveEffectiveDayKey(
            new Date(),
            tz,
            new Date(Date.now() + store.serverOffsetMs)
          );
        } else if (serverMs > Date.now() + 36 * 3600 * 1000) {
          effectiveDayKey = resolveEffectiveDayKey(new Date(), tz, new Date(serverMs));
        }
      }
    }

    const activeDayRef =
      effectiveDayKey === dayKey
        ? dayRef
        : doc(db, 'users', uid, 'streakDays', effectiveDayKey);
    const activeDaySnap = effectiveDayKey === dayKey ? daySnap : await tx.get(activeDayRef);

    const parsedState = rawState ? normalizeStateDoc(rawState, tz) : createEmptyState(tz);
    const parsedDay = activeDaySnap.exists()
      ? normalizeDayDoc(activeDaySnap.data())
      : createEmptyDayDoc();

    const applied =
      idList.length === 1
        ? applyStreakAction(parsedState, parsedDay, type, idList[0], effectiveDayKey, tz)
        : applyStreakActionsBatch(parsedState, parsedDay, type, idList, effectiveDayKey, tz);
    if (!applied.changed) {
      return applied;
    }

    tx.set(activeDayRef, {
      doubt: applied.nextDay.doubt,
      mcq: applied.nextDay.mcq,
      note: applied.nextDay.note,
      doneCount: applied.nextDay.doneCount,
      doubtIds: applied.nextDay.doubtIds,
      mcqIds: applied.nextDay.mcqIds,
      noteIds: applied.nextDay.noteIds,
    });

    tx.set(stateRef, {
      current: applied.nextState.current,
      best: applied.nextState.best,
      lostStreak: applied.nextState.lostStreak,
      lastActiveDay: applied.nextState.lastActiveDay,
      tz: applied.nextState.tz,
      unlocked: applied.nextState.unlocked,
      updatedAt: serverTimestamp(),
    });

    return applied;
  });
}

async function writeOfflineBatchBestEffort(
  uid: string,
  dayKey: string,
  nextState: StreakStateDoc,
  nextDay: StreakDayDoc
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid, 'streakDays', dayKey), {
      doubt: nextDay.doubt,
      mcq: nextDay.mcq,
      note: nextDay.note,
      doneCount: nextDay.doneCount,
      doubtIds: nextDay.doubtIds,
      mcqIds: nextDay.mcqIds,
      noteIds: nextDay.noteIds,
    });
    batch.set(doc(db, 'users', uid, 'streak', 'state'), {
      current: nextState.current,
      best: nextState.best,
      lostStreak: nextState.lostStreak,
      lastActiveDay: nextState.lastActiveDay,
      tz: nextState.tz,
      unlocked: nextState.unlocked,
      updatedAt: serverTimestamp(),
    });
    // Do not await indefinitely while offline — persistentLocalCache queues immediately
    void batch.commit().catch(() => {});
  } catch {
    // Offline localStorage queue still guarantees replay on reconnect
  }
}

const activeFlushes = new Map<string, Promise<void>>();
const pendingRetries = new Map<string, number>();

function scheduleSyncRetry(uid: string): void {
  if (typeof window === 'undefined' || pendingRetries.has(uid)) return;
  pendingRetries.set(uid, window.setTimeout(() => {
    pendingRetries.delete(uid);
    if (auth.currentUser?.uid === uid) void flushOfflineQueue(uid);
  }, 5000));
}

export async function flushOfflineQueue(uid = auth.currentUser?.uid): Promise<void> {
  if (!uid || uid !== auth.currentUser?.uid || isBrowserOffline()) return;
  const running = activeFlushes.get(uid);
  if (running) return running;
  const task = replayQueuedActions(uid).finally(() => activeFlushes.delete(uid));
  activeFlushes.set(uid, task);
  return task;
}

async function replayQueuedActions(uid: string): Promise<void> {
  try {
    const activeUid = uid || auth.currentUser?.uid;
    if (!activeUid || isBrowserOffline()) return;
    const queue = loadOfflineQueue(activeUid);
    const store = activeStores.get(activeUid);
    if (queue.length === 0) {
      if (store?.snapshot.syncPending) {
        store.snapshot = { ...store.snapshot, syncPending: false };
        emitStore(store);
      }
      return;
    }
    const remaining: PendingOfflineAction[] = [];

    for (const act of queue) {
      try {
        await commitActionTransaction(activeUid, act.type, act.itemId, act.dayKey, act.tz, store);
      } catch (err) {
        if (isNetworkOrOfflineError(err)) {
          remaining.push(act);
        }
        // Non-network permanent errors are dropped to avoid infinite loops
      }
    }

    // Preserve activity added while the network request was in flight.
    const additions = loadOfflineQueue(activeUid).filter(item => !queue.some(old =>
      old.type === item.type && old.itemId === item.itemId && old.dayKey === item.dayKey
    ));
    saveOfflineQueue(activeUid, [...remaining, ...additions]);
    if (store) {
      store.snapshot = { ...store.snapshot, syncPending: remaining.length + additions.length > 0 };
      emitStore(store);
    }

    if (store && remaining.length < queue.length) {
      void fetchLast35Days(activeUid)
        .then((days) => {
          store.confirmedDays = days;
          store.snapshot = { ...store.snapshot, days: { ...days } };
          emitStore(store);
        })
        .catch(() => {});
    }
  } catch {
    // Never throw from offline sync
  }
}

const trackQueuesByUid = new Map<string, Promise<void>>();

/**
 * Single public entry point to track streak progress after an underlying action succeeds.
 * - type: "doubt" | "mcq" | "note"
 * - itemId: unique ID of the comment/post/MCQ for strict idempotency
 * Wrapped in try/catch: NEVER blocks or breaks posting, commenting, or MCQs.
 */
export async function trackStreakBatch(
  type: StreakTaskType,
  itemIds: string[]
): Promise<TrackStreakResult> {
  try {
    const uid = auth.currentUser?.uid;
    const cleanIds = Array.from(
      new Set(itemIds.map((id) => String(id || '').trim()).filter(Boolean))
    );
    if (!uid || cleanIds.length === 0 || uid.startsWith('guest_')) {
      return { tracked: false, reason: 'unauthenticated_or_invalid' };
    }

    const run = async (): Promise<TrackStreakResult> => {
      const store = activeStores.get(uid);
      const { todayKey, tz } = getEffectiveTodayForStore(store);

      const prevSnap = store ? store.snapshot : null;
      const baseState = store ? store.snapshot.state : createEmptyState(tz);
      const baseDay = store ? store.snapshot.days[todayKey] || createEmptyDayDoc() : createEmptyDayDoc();

      const optimistic =
        cleanIds.length === 1
          ? applyStreakAction(baseState, baseDay, type, cleanIds[0], todayKey, tz)
          : applyStreakActionsBatch(baseState, baseDay, type, cleanIds, todayKey, tz);

      if (store && !store.snapshot.loading && !optimistic.changed) {
        return { tracked: false, reason: optimistic.reason };
      }

      let optimisticallyToastedDays: number[] = [];
      if (store && optimistic.changed) {
        const toasted = getToastedBadgeDays(uid);
        const freshToasts = optimistic.newlyUnlocked.filter((m) => !toasted.has(m.days));
        if (freshToasts.length > 0) {
          optimisticallyToastedDays = freshToasts.map((m) => m.days);
          markBadgeDaysToasted(uid, optimisticallyToastedDays);
        }
        store.eventSeq += 1;
        store.snapshot = {
          ...store.snapshot,
          state: optimistic.nextState,
          days: {
            ...store.snapshot.days,
            [todayKey]: optimistic.nextDay,
          },
          todayKey,
          tz,
          lastEvent: {
            id: store.eventSeq,
            type,
            itemId: cleanIds[cleanIds.length - 1],
            streakIncreased: optimistic.streakIncreased,
            prevStreak: optimistic.prevStreak,
            nextStreak: optimistic.nextState.current,
            dayJustCounted: optimistic.dayJustCounted,
            becamePerfectDay: optimistic.becamePerfectDay,
            taskJustCompleted: optimistic.taskJustCompleted,
            newlyUnlocked: freshToasts,
          },
        };
        emitStore(store);
      }

      if (isBrowserOffline()) {
        for (const cleanId of cleanIds) {
          enqueueOfflineAction(uid, {
            type,
            itemId: cleanId,
            dayKey: todayKey,
            tz,
            ts: Date.now(),
          });
        }
        if (store) {
          store.snapshot = { ...store.snapshot, syncPending: loadOfflineQueue(uid).length > 0 };
          emitStore(store);
        }
        if (optimistic.changed) {
          await writeOfflineBatchBestEffort(uid, todayKey, optimistic.nextState, optimistic.nextDay);
        }
        return {
          tracked: true,
          queuedOffline: true,
          state: optimistic.nextState,
          day: optimistic.nextDay,
          newlyUnlocked: optimistic.newlyUnlocked,
        };
      }

      let lastErr: unknown = null;
      for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt++) {
        try {
          const result = await commitActionTransaction(uid, type, cleanIds, todayKey, tz, store);
          if (store && result.changed) {
            store.confirmedState = result.nextState;
            store.confirmedDays = {
              ...store.confirmedDays,
              [todayKey]: result.nextDay,
            };
            store.snapshot = {
              ...store.snapshot,
              state: result.nextState,
              days: {
                ...store.snapshot.days,
                [todayKey]: result.nextDay,
              },
              todayKey,
              tz,
            };
            emitStore(store);
          }
          return {
            tracked: result.changed,
            reason: result.reason,
            state: result.nextState,
            day: result.nextDay,
            newlyUnlocked: result.newlyUnlocked,
          };
        } catch (err) {
          lastErr = err;
          if (isNetworkOrOfflineError(err)) {
            for (const cleanId of cleanIds) {
              enqueueOfflineAction(uid, {
                type,
                itemId: cleanId,
                dayKey: todayKey,
                tz,
                ts: Date.now(),
              });
            }
            if (optimistic.changed) {
              await writeOfflineBatchBestEffort(uid, todayKey, optimistic.nextState, optimistic.nextDay);
            }
            if (!isBrowserOffline()) scheduleSyncRetry(uid);
            if (store) {
              store.snapshot = { ...store.snapshot, syncPending: loadOfflineQueue(uid).length > 0 };
              emitStore(store);
            }
            return {
              tracked: true,
              queuedOffline: true,
              state: optimistic.nextState,
              day: optimistic.nextDay,
            };
          }
          if (attempt < MAX_RETRY_ATTEMPTS - 1) {
            await delay(300 * Math.pow(2, attempt));
          }
        }
      }

      console.error('[BoardlyStreak] Failed to commit streak action after retries:', {
        uid,
        type,
        itemCount: cleanIds.length,
        dayKey: todayKey,
        error: lastErr,
      });

      if (optimisticallyToastedDays.length > 0) {
        unmarkBadgeDaysToasted(uid, optimisticallyToastedDays);
      }
      if (store && prevSnap) {
        store.snapshot = {
          ...prevSnap,
          lastEvent: prevSnap.lastEvent,
        };
        emitStore(store);
      }

      return {
        tracked: false,
        reason: lastErr instanceof Error ? lastErr.message : 'transaction_failed',
      };
    };

    const prevQueue = trackQueuesByUid.get(uid) || Promise.resolve();
    let result: TrackStreakResult = { tracked: false };
    const nextQueue = prevQueue
      .catch(() => {})
      .then(async () => {
        result = await run();
      });
    trackQueuesByUid.set(uid, nextQueue);
    await nextQueue;
    return result;
  } catch (err) {
    console.error('[BoardlyStreak] Unexpected streak tracking error:', err);
    return { tracked: false, reason: 'caught_error' };
  }
}

export async function trackStreak(
  type: StreakTaskType,
  itemId: string
): Promise<TrackStreakResult> {
  return trackStreakBatch(type, [itemId]);
}

// Expose global reference matching BoardlyStreak.track(type, itemId)
if (typeof window !== 'undefined') {
  (window as Window & { BoardlyStreak?: { track: typeof trackStreak } }).BoardlyStreak = {
    track: trackStreak,
  };
}

import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronDown,
  Check,
  MessageSquare,
  ListChecks,
  PenLine,
  WifiOff,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useSmartBack, isUserAuthenticated } from '@/utils/homeUrl';
import { PageMeta } from '@/components/ui/PageMeta';
import {
  STREAK_MILESTONES,
  STREAK_TASKS,
  addDaysToKey,
  createEmptyDayDoc,
  createEmptyState,
  dayKeyToNoonLocalDate,
  formatTimeLeftToday,
  getDeviceTimezone,
  formatDayKeyInTz,
  retryUserStreakLoad,
  subscribeUserStreak,
  type StreakMilestone,
  type StreakSnapshot,
} from '@/services/boardlyStreakService';

const FLAME_MATRIX = [
  '...#...',
  '..###..',
  '..###.#',
  '.######',
  '#######',
  '#######',
  '#######',
  '.#####.',
  '..###..',
] as const;

const WEEKDAY_HEADERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function formatShortDate(d: Date, opts: Intl.DateTimeFormatOptions): string {
  try {
    return d.toLocaleDateString('en', opts);
  } catch {
    return '';
  }
}

function DotMatrixFlame({
  lit,
  hot,
  animateDots,
}: {
  lit: boolean;
  hot: boolean;
  animateDots: boolean;
}) {
  return (
    <svg
      className={`stk-flame${hot ? ' hot' : ''}`}
      viewBox="0 0 7 9"
      aria-hidden="true"
    >
      {FLAME_MATRIX.map((row, y) =>
        row.split('').map((ch, x) => {
          if (ch !== '#') return null;
          const isInner = y >= 5 && x >= 2 && x <= 4;
          const fill = lit ? (isInner ? 'var(--stk-amb)' : 'var(--stk-red)') : 'currentColor';
          const delayMs = (8 - y) * 60 + x * 8;
          return (
            <circle
              key={`${x}-${y}`}
              cx={x + 0.5}
              cy={y + 0.5}
              r={0.38}
              className={animateDots && lit ? 'stk-fd' : undefined}
              style={{
                fill,
                opacity: lit ? 1 : 0.25,
                ...(animateDots && lit ? { animationDelay: `${delayMs}ms` } : {}),
              }}
            />
          );
        })
      )}
    </svg>
  );
}

function StreakLoadingSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading streak">
      <section className="stk-c stk-hero">
        <div className="stk-hrow">
          <div className="stk-skel" style={{ width: 64, height: 82, opacity: 0.22 }} />
          <div style={{ flex: 1 }}>
            <div className="stk-skel" style={{ width: 112, height: 72, opacity: 0.22 }} />
            <div className="stk-skel" style={{ width: 88, height: 16, marginTop: 10, opacity: 0.18 }} />
          </div>
        </div>
        <div className="stk-skel" style={{ width: '82%', height: 18, marginTop: 18, opacity: 0.18 }} />
        <div className="stk-wk">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="stk-dy">
              <div className="stk-skel" style={{ width: 12, height: 12, opacity: 0.16 }} />
              <div className="stk-skel" style={{ width: 38, height: 38, borderRadius: '50%', opacity: 0.2 }} />
            </div>
          ))}
        </div>
      </section>

      <section className="stk-c">
        <div className="stk-skel" style={{ width: 96, height: 20, marginBottom: 14 }} />
        {[0, 1, 2].map((i) => (
          <div key={i} className="stk-skel" style={{ width: '100%', height: 64, borderRadius: 22, marginTop: i ? 8 : 0 }} />
        ))}
      </section>

      <section className="stk-c">
        <div className="stk-skel" style={{ width: 132, height: 20, marginBottom: 14 }} />
        <div className="stk-cg">
          {Array.from({ length: 35 }).map((_, i) => (
            <div key={i} className="stk-skel" style={{ aspectRatio: '1', borderRadius: 11 }} />
          ))}
        </div>
      </section>
    </div>
  );
}

export function StreaksPage() {
  const { user, profileLoading, authStatus, isGuest } = useAuth();
  const navigate = useNavigate();
  const handleBack = useSmartBack();

  const isSignedInRealUser =
    isUserAuthenticated(user, profileLoading, authStatus) &&
    Boolean(user?.uid) &&
    !isGuest &&
    !user?.uid?.startsWith('guest_');

  const initialTz = useMemo(() => getDeviceTimezone(), []);
  const [snap, setSnap] = useState<StreakSnapshot>(() => ({
    state: createEmptyState(initialTz),
    days: {},
    todayKey: formatDayKeyInTz(new Date(), initialTz),
    tz: initialTz,
    loading: true,
    offline: typeof navigator !== 'undefined' && navigator.onLine === false,
    error: null,
    lastEvent: null,
  }));

  const [displayCount, setDisplayCount] = useState<number>(0);
  const [timeLeftLabel, setTimeLeftLabel] = useState<string>(() => formatTimeLeftToday());
  const [howOpen, setHowOpen] = useState<boolean>(true);
  const [entranceDone, setEntranceDone] = useState<boolean>(false);
  const [popToday, setPopToday] = useState<boolean>(false);
  const [justUnlockedDay, setJustUnlockedDay] = useState<number | null>(null);
  const [activeToast, setActiveToast] = useState<StreakMilestone | null>(null);
  const [toastVisible, setToastVisible] = useState<boolean>(false);

  const heroRef = useRef<HTMLElement | null>(null);
  const numRef = useRef<HTMLElement | null>(null);
  const msgRef = useRef<HTMLParagraphElement | null>(null);
  const msStripRef = useRef<HTMLDivElement | null>(null);
  const ckRefs = useRef<Record<string, HTMLSpanElement | null>>({});

  const lastHandledEventIdRef = useRef<number>(0);
  const prevMsgRef = useRef<string>('');
  const countRafRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const popTimerRef = useRef<number | null>(null);
  const hasCountedInitialRef = useRef<boolean>(false);

  // Subscribe to Firestore streak state + last 35 days (strictly 1 onSnapshot + 1 limit(35) query)
  useEffect(() => {
    if (!isSignedInRealUser || !user?.uid) return;
    hasCountedInitialRef.current = false;
    setEntranceDone(false);
    const unsub = subscribeUserStreak(user.uid, (next) => {
      setSnap(next);
    });
    return unsub;
  }, [isSignedInRealUser, user?.uid]);

  // Keep "Xh YYm left today" live every 30s + on visibility/focus
  useEffect(() => {
    const updateClock = () => setTimeLeftLabel(formatTimeLeftToday());
    updateClock();
    const id = window.setInterval(updateClock, 30_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') updateClock();
    };
    window.addEventListener('focus', updateClock);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', updateClock);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [snap.todayKey]);

  // Cleanup timers/rAF on unmount
  useEffect(() => {
    return () => {
      if (countRafRef.current) window.cancelAnimationFrame(countRafRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (popTimerRef.current !== null) window.clearTimeout(popTimerRef.current);
    };
  }, []);

  const todayDoc = snap.days[snap.todayKey] || createEmptyDayDoc();
  const doneCount = todayDoc.doneCount;
  const currentStreak = snap.state.current;
  const bestStreak = Math.max(snap.state.best, currentStreak);
  const lostStreak = currentStreak === 0 ? snap.state.lostStreak : 0;
  const isPerfectDay = doneCount === 3;

  // Count-up animation on initial load, instant updates afterwards
  useEffect(() => {
    if (snap.loading) return;
    if (countRafRef.current) window.cancelAnimationFrame(countRafRef.current);

    if (!hasCountedInitialRef.current && !prefersReducedMotion() && currentStreak > 0) {
      hasCountedInitialRef.current = true;
      const t0 = performance.now();
      const target = currentStreak;
      setDisplayCount(0);
      const step = (now: number) => {
        const p = Math.min(1, (now - t0) / 800);
        const eased = 1 - Math.pow(1 - p, 3);
        setDisplayCount(Math.round(target * eased));
        if (p < 1) {
          countRafRef.current = window.requestAnimationFrame(step);
        }
      };
      countRafRef.current = window.requestAnimationFrame(step);
    } else {
      hasCountedInitialRef.current = true;
      setDisplayCount(currentStreak);
    }
  }, [snap.loading, currentStreak]);

  // Mark entrance animations complete after first loaded render
  useEffect(() => {
    if (snap.loading || entranceDone) return;
    const t = window.setTimeout(() => setEntranceDone(true), 900);
    return () => window.clearTimeout(t);
  }, [snap.loading, entranceDone]);

  // Burst celebration particles (strictly transform + opacity)
  const triggerBurst = useCallback((count: number) => {
    const hero = heroRef.current;
    const numEl = numRef.current;
    if (!hero || !numEl || !hero.animate || prefersReducedMotion()) return;

    const r = numEl.getBoundingClientRect();
    const hr = hero.getBoundingClientRect();
    const cx = r.left - hr.left + r.width / 2;
    const cy = r.top - hr.top + r.height / 2;

    for (let i = 0; i < count; i++) {
      const dot = document.createElement('i');
      dot.className = 'stk-bp';
      dot.style.left = `${cx}px`;
      dot.style.top = `${cy}px`;
      hero.appendChild(dot);
      const angle = (i / count) * Math.PI * 2;
      const dist = 60 + Math.random() * (count > 16 ? 90 : 50);
      const anim = dot.animate(
        [
          { transform: 'translate(0, 0) scale(1)', opacity: 1 },
          {
            transform: `translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist}px) scale(0.2)`,
            opacity: 0,
          },
        ],
        { duration: 750, easing: 'cubic-bezier(.2,.7,.3,1)' }
      );
      anim.onfinish = () => dot.remove();
    }
  }, []);

  const showUnlockToast = useCallback((milestone: StreakMilestone) => {
    setActiveToast(milestone);
    setToastVisible(true);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastVisible(false);
      toastTimerRef.current = null;
    }, 3400);
  }, []);

  // React to live track/sync events (animations, bursts, badge unlock toast once)
  useEffect(() => {
    const ev = snap.lastEvent;
    if (!ev || ev.id === lastHandledEventIdRef.current) return;
    lastHandledEventIdRef.current = ev.id;

    if (ev.taskJustCompleted && !prefersReducedMotion()) {
      const ck = ckRefs.current[ev.type];
      if (ck && ck.animate) {
        ck.animate(
          [{ transform: 'scale(.6)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }],
          { duration: 450, easing: 'ease-out' }
        );
      }
    }

    if (ev.dayJustCounted) {
      setPopToday(true);
      if (popTimerRef.current !== null) window.clearTimeout(popTimerRef.current);
      popTimerRef.current = window.setTimeout(() => setPopToday(false), 600);
    }

    if (ev.streakIncreased) {
      if (numRef.current && numRef.current.animate && !prefersReducedMotion()) {
        numRef.current.animate([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], {
          duration: 380,
          easing: 'ease-out',
        });
      }
      triggerBurst(16);
    }

    if (ev.becamePerfectDay) {
      triggerBurst(30);
    }

    if (ev.newlyUnlocked.length > 0) {
      const latest = ev.newlyUnlocked[ev.newlyUnlocked.length - 1];
      setJustUnlockedDay(latest.days);
      showUnlockToast(latest);
    }
  }, [snap.lastEvent, showUnlockToast, triggerBurst]);

  // Dynamic hero message (verbatim copy from reference)
  const heroMessage = useMemo(() => {
    if (doneCount === 3) return 'Perfect day. All three done, see you tomorrow.';
    if (doneCount > 0) return 'Today is counted. Finish the other tasks for a perfect day.';
    if (currentStreak > 0) return `Do one thing today to keep your ${currentStreak}-day streak alive.`;
    if (lostStreak > 0) return `Your ${lostStreak}-day streak ended. Start a new one today.`;
    return 'Do one thing today to start your first streak.';
  }, [doneCount, currentStreak, lostStreak]);

  // Subtle fade-slide when status copy changes
  useEffect(() => {
    if (prevMsgRef.current && prevMsgRef.current !== heroMessage) {
      const el = msgRef.current;
      if (el && el.animate && !prefersReducedMotion()) {
        el.animate(
          [
            { opacity: 0, transform: 'translateY(6px)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 300 }
        );
      }
    }
    prevMsgRef.current = heroMessage;
  }, [heroMessage]);

  // 7-day week strip (6 days ago -> today)
  const weekDays = useMemo(() => {
    const list: Array<{
      ago: number;
      key: string;
      date: Date;
      on: boolean;
      narrow: string;
      longName: string;
    }> = [];
    for (let k = 6; k >= 0; k--) {
      const key = addDaysToKey(snap.todayKey, -k);
      const date = dayKeyToNoonLocalDate(key);
      const on = (snap.days[key]?.doneCount || 0) > 0;
      list.push({
        ago: k,
        key,
        date,
        on,
        narrow: formatShortDate(date, { weekday: 'narrow' }),
        longName: formatShortDate(date, { weekday: 'long' }),
      });
    }
    return list;
  }, [snap.todayKey, snap.days]);

  // 5-week calendar grid (Mon–Sun, 35 cells)
  const calendarModel = useMemo(() => {
    const todayDate = dayKeyToNoonLocalDate(snap.todayKey);
    const dow = (todayDate.getDay() + 6) % 7; // Mon=0..Sun=6
    const cells: Array<{
      index: number;
      ago: number;
      future: boolean;
      key: string;
      level: number;
      label: string;
      title: string;
    }> = [];

    for (let c = 0; c < 35; c++) {
      const ago = dow + 28 - c;
      if (ago < 0) {
        cells.push({
          index: c,
          ago,
          future: true,
          key: `fu-${c}`,
          level: 0,
          label: '',
          title: '',
        });
        continue;
      }
      const key = addDaysToKey(snap.todayKey, -ago);
      const dd = dayKeyToNoonLocalDate(key);
      const v = snap.days[key]?.doneCount || 0;
      const level = v >= 3 ? 3 : v;
      const label =
        dd.getDate() === 1
          ? `${formatShortDate(dd, { month: 'short' })} 1`
          : String(dd.getDate());
      cells.push({
        index: c,
        ago,
        future: false,
        key,
        level,
        label,
        title: formatShortDate(dd, { month: 'short', day: 'numeric' }),
      });
    }

    const startDate = dayKeyToNoonLocalDate(addDaysToKey(snap.todayKey, -(dow + 28)));
    const rangeLabel = `${formatShortDate(startDate, { month: 'short', day: 'numeric' })} to ${formatShortDate(
      todayDate,
      { month: 'short', day: 'numeric' }
    )}`;

    return { cells, rangeLabel };
  }, [snap.todayKey, snap.days]);

  // Milestones computation (unlocked badges come from both state.unlocked & currentStreak)
  const milestoneModel = useMemo(() => {
    const unlockedSet = new Set<number>(snap.state.unlocked);
    for (const m of STREAK_MILESTONES) {
      if (m.days <= currentStreak) unlockedSet.add(m.days);
    }

    let prevTarget = 0;
    let nextTarget: StreakMilestone | null = null;
    for (const m of STREAK_MILESTONES) {
      if (m.days <= currentStreak) {
        prevTarget = m.days;
      } else {
        nextTarget = m;
        break;
      }
    }

    const unlockedCount = STREAK_MILESTONES.filter((m) => unlockedSet.has(m.days)).length;
    const remaining = nextTarget ? Math.max(0, nextTarget.days - currentStreak) : 0;
    const progressRatio = nextTarget
      ? Math.max(0, Math.min(1, (currentStreak - prevTarget) / (nextTarget.days - prevTarget)))
      : 1;
    const progressText = nextTarget
      ? `${remaining} ${remaining === 1 ? 'day' : 'days'} to ${nextTarget.name}`
      : 'Every badge unlocked. Legend.';

    return { unlockedSet, nextTarget, unlockedCount, progressRatio, progressText };
  }, [snap.state.unlocked, currentStreak]);

  // Auto-scroll milestone strip to newly unlocked or next target card
  useEffect(() => {
    if (snap.loading || !msStripRef.current) return;
    const strip = msStripRef.current;
    const target =
      strip.querySelector<HTMLElement>('.stk-mc.unl') ||
      strip.querySelector<HTMLElement>('.stk-mc.nx') ||
      strip.querySelector<HTMLElement>('.stk-mc.on:last-of-type');
    if (target) {
      strip.scrollTo({
        left: Math.max(0, target.offsetLeft - 70),
        behavior: justUnlockedDay && !prefersReducedMotion() ? 'smooth' : 'auto',
      });
    }
  }, [snap.loading, justUnlockedDay]);

  const handleRetry = useCallback(() => {
    if (user?.uid) {
      retryUserStreakLoad(user.uid);
    }
  }, [user?.uid]);

  const renderTaskIcon = (key: 'doubt' | 'mcq' | 'note') => {
    if (key === 'doubt') return <MessageSquare size={20} strokeWidth={1.8} aria-hidden="true" />;
    if (key === 'mcq') return <ListChecks size={20} strokeWidth={1.8} aria-hidden="true" />;
    return <PenLine size={20} strokeWidth={1.8} aria-hidden="true" />;
  };

  // Logged-out view ("Log in to start your streak")
  if (!profileLoading && !isSignedInRealUser) {
    return (
      <div className="stk-root">
        <PageMeta
          title="Boardly Streak"
          description="Track your daily Boardly study streak across doubts, MCQs, and shared notes."
          noindex={true}
        />
        <main className="stk-wrap">
          <header className="stk-hd">
            <button
              className="stk-rb"
              type="button"
              aria-label="Back"
              onClick={handleBack}
            >
              <ChevronLeft size={22} strokeWidth={1.8} aria-hidden="true" />
            </button>
            <div>
              <div className="stk-eb">
                <span className="stk-dt" aria-hidden="true" />
                BOARDLY
              </div>
              <h1 className="stk-d">Streak</h1>
            </div>
          </header>

          <section className="stk-c stk-auth-card" aria-label="Log in to start your streak">
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <DotMatrixFlame lit={true} hot={false} animateDots={true} />
            </div>
            <h2 className="stk-d">Log in to start your streak</h2>
            <p>
              Keep a daily study rhythm by answering doubts, solving 5 MCQs, or sharing a note in Commons.
            </p>
            <button
              type="button"
              className="stk-cta-btn"
              onClick={() => navigate('/login?redirect=/dashboard/streak')}
            >
              Log in
            </button>
          </section>
        </main>
      </div>
    );
  }

  const animateEntrance = !entranceDone && !prefersReducedMotion();

  const toastPortal =
    typeof document !== 'undefined' && activeToast
      ? createPortal(
          <div
            className={`stk-toast${toastVisible ? ' on' : ''}`}
            role="status"
            aria-live="polite"
          >
            <span
              className="stk-mb stk-d stk-raise"
              style={{ '--c': activeToast.color } as React.CSSProperties}
            >
              {activeToast.days}
            </span>
            <span>
              <b>{activeToast.name}</b>
              <small>Badge unlocked</small>
            </span>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="stk-root">
      <PageMeta
        title="Boardly Streak"
        description="Track your daily Boardly study streak across doubts, MCQs, and shared notes."
        noindex={true}
      />

      <main className="stk-wrap">
        <header className="stk-hd">
          <button
            className="stk-rb"
            type="button"
            aria-label="Back"
            onClick={handleBack}
          >
            <ChevronLeft size={22} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <div>
            <div className="stk-eb">
              <span className="stk-dt" aria-hidden="true" />
              BOARDLY
            </div>
            <h1 className="stk-d">Streak</h1>
          </div>
        </header>

        {snap.offline && (
          <div className="stk-status-bar" role="status">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <WifiOff size={16} strokeWidth={2} aria-hidden="true" />
              <span>Offline — activity will sync when you&apos;re back online</span>
            </span>
          </div>
        )}

        {snap.error && (
          <div className="stk-status-bar is-error" role="alert">
            <span>{snap.error}</span>
            <button type="button" className="stk-cta-btn" onClick={handleRetry}>
              <RotateCcw size={14} strokeWidth={2.2} aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {snap.loading || profileLoading ? (
          <StreakLoadingSkeleton />
        ) : (
          <>
            {/* HERO CARD */}
            <section
              ref={heroRef}
              className={`stk-c stk-hero${isPerfectDay ? ' perfect' : ''}`}
              aria-label="Current streak"
            >
              <div className="stk-hrow">
                <DotMatrixFlame
                  lit={currentStreak > 0}
                  hot={isPerfectDay}
                  animateDots={animateEntrance || Boolean(snap.lastEvent?.streakIncreased && snap.lastEvent.prevStreak === 0)}
                />
                <div className="stk-num">
                  <b
                    ref={numRef}
                    className={`stk-d${displayCount === 0 ? ' z' : ''}`}
                  >
                    {displayCount}
                  </b>
                  <span>day streak</span>
                </div>
              </div>

              <p ref={msgRef} className="stk-msg" aria-live="polite">
                {heroMessage}
              </p>

              <div className="stk-wk">
                {weekDays.map((day, idx) => {
                  const stateCls =
                    day.ago === 0 ? (day.on ? 'on' : 'now') : day.on ? 'on' : 'ms';
                  const ariaStatus = day.on
                    ? ', done'
                    : day.ago === 0
                    ? ', not done yet'
                    : ', missed';
                  return (
                    <div
                      key={day.key}
                      className={`stk-dy${day.ago === 0 ? ' now' : ''}${animateEntrance ? ' in' : ''}`}
                      style={{ '--i': idx } as React.CSSProperties}
                    >
                      <span>{day.narrow}</span>
                      <div
                        className={`stk-dd ${stateCls}${day.ago === 0 && popToday ? ' pop' : ''}`}
                        role="img"
                        aria-label={`${day.longName}${ariaStatus}`}
                      >
                        {day.on && <Check size={18} strokeWidth={2.8} aria-hidden="true" />}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="stk-hf">
                <span>{bestStreak > 0 ? `Best: ${bestStreak} days` : 'No best streak yet'}</span>
                <span className={`stk-pill${doneCount > 0 ? ' ok' : ''}`}>
                  {doneCount === 3
                    ? 'Perfect day'
                    : doneCount > 0
                    ? 'Counted today'
                    : timeLeftLabel}
                </span>
              </div>
            </section>

            {/* TODAY TASKS CARD */}
            <section className="stk-c" aria-label="Today">
              <div className="stk-sh">
                <h2>Today</h2>
                <span>{doneCount} of 3 done</span>
              </div>
              <p className="stk-note">Boardly detects these on its own as you use the site.</p>
              <div>
                {STREAK_TASKS.map((task) => {
                  const val = todayDoc[task.key];
                  const isDone = val >= task.goal;
                  const subText = isDone
                    ? 'Done'
                    : val > 0 && task.goal > 1
                    ? `${val} of ${task.goal} solved`
                    : task.subtitle;
                  const ratio = Math.max(0, Math.min(1, val / task.goal));

                  return (
                    <div
                      key={task.key}
                      className={`stk-tk${isDone ? ' done' : ''}`}
                      role="group"
                      aria-label={`${task.title}${isDone ? ', done' : ', not done yet'}`}
                    >
                      <span className="stk-ti">{renderTaskIcon(task.key)}</span>
                      <span className="stk-tx">
                        <b>{task.title}</b>
                        <small>{subText}</small>
                        {task.goal > 1 && (
                          <div className="stk-bar" aria-hidden="true">
                            <i style={{ '--p': ratio } as React.CSSProperties} />
                          </div>
                        )}
                      </span>
                      <span
                        ref={(el) => {
                          ckRefs.current[task.key] = el;
                        }}
                        className="stk-ck"
                        aria-hidden="true"
                      >
                        <Check size={16} strokeWidth={2.8} />
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* LAST 5 WEEKS CALENDAR CARD */}
            <section className="stk-c" aria-label="Activity calendar">
              <div className="stk-sh">
                <h2>Last 5 weeks</h2>
                <span>{calendarModel.rangeLabel}</span>
              </div>
              <div className="stk-cg">
                {WEEKDAY_HEADERS.map((w, idx) => (
                  <div key={`wh-${idx}`} className="stk-wh">
                    {w}
                  </div>
                ))}
                {calendarModel.cells.map((cell) => {
                  if (cell.future) {
                    return <div key={cell.key} className="stk-cell fu" aria-hidden="true" />;
                  }
                  return (
                    <div
                      key={cell.key}
                      className={`stk-cell${cell.level ? ` l${cell.level}` : ''}${
                        cell.ago === 0 ? ' now' : ''
                      }${animateEntrance ? ' in' : ''}${cell.ago === 0 && popToday ? ' pop' : ''}`}
                      style={{ '--i': cell.index } as React.CSSProperties}
                      title={cell.title}
                    >
                      {cell.label}
                    </div>
                  );
                })}
              </div>
              <div className="stk-lg">
                Less
                <i style={{ background: 'var(--surface-muted)' }} />
                <i style={{ background: 'color-mix(in srgb, var(--stk-red) 30%, var(--card))' }} />
                <i style={{ background: 'color-mix(in srgb, var(--stk-red) 62%, var(--card))' }} />
                <i style={{ background: 'var(--stk-red)' }} />
                More
              </div>
            </section>

            {/* MILESTONES CARD */}
            <section className="stk-c" aria-label="Milestones">
              <div className="stk-sh">
                <h2>Milestones</h2>
                <span>
                  {milestoneModel.unlockedCount} of {STREAK_MILESTONES.length} unlocked
                </span>
              </div>
              <div ref={msStripRef} className="stk-ms" data-swipe-ignore="true">
                {STREAK_MILESTONES.map((m, idx) => {
                  const isUnlocked = milestoneModel.unlockedSet.has(m.days);
                  const isNext = milestoneModel.nextTarget?.days === m.days;
                  const isJustUnlocked = justUnlockedDay === m.days;
                  return (
                    <div
                      key={m.days}
                      className={`stk-mc${isUnlocked ? ' on' : isNext ? ' nx' : ''}${
                        animateEntrance ? ' in' : ''
                      }${isJustUnlocked ? ' unl' : ''}`}
                      style={{ '--c': m.color, '--i': idx } as React.CSSProperties}
                    >
                      <div className="stk-mb stk-d">{m.days}</div>
                      <strong>{m.name}</strong>
                      <small>{m.days === 365 ? '1 year' : `${m.days} days`}</small>
                    </div>
                  );
                })}
              </div>
              <div className="stk-pg">
                <div>{milestoneModel.progressText}</div>
                <div className="stk-bar" aria-hidden="true">
                  <i style={{ '--p': milestoneModel.progressRatio } as React.CSSProperties} />
                </div>
              </div>
            </section>

            {/* HOW STREAKS WORK CARD (verbatim reference copy) */}
            <section className="stk-c" aria-label="How streaks work">
              <button
                className="stk-hw"
                type="button"
                aria-expanded={howOpen}
                aria-controls="stk-how-body"
                onClick={() => setHowOpen((prev) => !prev)}
              >
                <h2>How streaks work</h2>
                <ChevronDown size={22} strokeWidth={1.8} aria-hidden="true" />
              </button>
              {howOpen && (
                <div className="stk-hb" id="stk-how-body">
                  <ul>
                    <li>
                      <span>
                        <b>Any one task counts.</b> Answer a doubt, solve 5 MCQs or share a note and
                        the day is yours. Boardly detects it automatically.
                      </span>
                    </li>
                    <li>
                      <span>
                        <b>Do all three for a perfect day.</b> The flame lights up. It does not
                        change your streak, it is just for bragging rights.
                      </span>
                    </li>
                    <li>
                      <span>
                        <b>Days reset at midnight</b> in your local time.
                      </span>
                    </li>
                    <li>
                      <span>
                        <b>Miss a full day and the streak goes back to 0.</b> Your best streak is
                        always kept.
                      </span>
                    </li>
                    <li>
                      <span>
                        <b>Badges unlock</b> at 3, 7, 14, 30, 60, 100 and 365 days.
                      </span>
                    </li>
                  </ul>
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {toastPortal}
    </div>
  );
}

export default StreaksPage;

import '@/styles/studentProgress.css';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight, CalendarDays, Check, ChevronLeft, CircleHelp,
  Clock3, Flame, ListChecks, MessageSquare, PenLine, Trophy,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { useSmartBack, isUserAuthenticated } from '@/utils/homeUrl';
import { PageMeta } from '@/components/ui/PageMeta';
import { AdSlot } from '@/components/AdSlot';
import {
  STREAK_MILESTONES, STREAK_TASKS,
  addDaysToKey, createEmptyDayDoc, dayKeyToNoonLocalDate,
  flushOfflineQueue, formatTimeLeftToday, retryUserStreakLoad, subscribeUserStreak,
  type StreakMilestone, type StreakSnapshot,
} from '@/services/boardlyStreakService';
import './streakPageLayout.css';


const MILESTONE_LABELS: Readonly<Partial<Record<number, string>>> = {
  3: 'First Steps', 7: 'Momentum', 14: 'Focused Learner', 30: 'Academic Achiever',
  60: 'Knowledge Seeker', 100: 'Centurion Scholar', 365: 'Boardly Legend',
};
const milestoneName = (milestone: StreakMilestone) => MILESTONE_LABELS[milestone.days] ?? milestone.name;
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TASK_ICONS = { doubt: MessageSquare, mcq: ListChecks, note: PenLine };
const TASK_LINKS = { doubt: '/commons', mcq: '/dashboard/practice', note: '/commons' };
const TASK_ACTIONS = { doubt: 'Browse doubts', mcq: 'Practice MCQs', note: 'Go to Commons' };
const STREAK_ROUTE = '/dashboard/streaks';
const dateFormatter = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });
const weekdayFormatter = new Intl.DateTimeFormat('en', { weekday: 'short' });
const displayDate = (d: Date) => dateFormatter.format(d);
const activitiesLabel = (count: number) => `${count} of 3 activities complete`;

function PixelFlame() {
  const pattern = useId();
  return (
    <div className="stx-hero-art">
      <svg className="stx-flame" viewBox="0 0 100 122" aria-hidden="true" focusable="false">
        <defs>
          <pattern id={pattern} width="5" height="5" patternUnits="userSpaceOnUse">
            <circle cx="2.5" cy="2.5" r="1.9" fill="white" />
          </pattern>
          <mask id={pattern + '-mask'}><rect width="100" height="122" fill={`url(#${pattern})`} /></mask>
        </defs>
        <g mask={`url(#${pattern}-mask)`}>
          <path className="stx-fire" fill="#ff383d" d="M50 116 Q5 115 13 65 Q19 80 28 73 Q17 43 44 12 Q38 42 57 48 Q70 33 66 3 Q94 38 80 65 Q90 61 90 48 Q105 111 50 116Z" />
          <path className="stx-ember" fill="#ff995e" d="M50 112 Q25 106 35 77 Q40 85 46 82 Q42 67 57 54 Q54 70 65 78 Q78 102 50 112Z" />
        </g>
      </svg>
    </div>
  );
}

function StreakLoadingSkeleton({ historyOnly = false }: { historyOnly?: boolean }) {
  return (
    <>
      {(historyOnly ? ['tasks', 'calendar'] : ['hero', 'tasks', 'calendar', 'badges']).map((part) => (
        <section key={part} className={`stx-panel stx-${part} stx-skeleton`} aria-hidden="true">
          <span /><span /><span />
        </section>
      ))}
    </>
  );
}

function StreakRules({ timezone }: { timezone?: string }) {
  return (
    <details className="stx-panel stx-rules">
      <summary><CircleHelp size={20} aria-hidden="true" /> <span>How streaks work</span></summary>
      <ul>
        <li><b>Any one task counts.</b> Boardly records qualifying activity automatically.</li>
        <li><b>Do all three for a perfect day.</b> It still adds one day to your streak.</li>
        <li><b>Days reset at midnight</b> in your streak time zone{timezone ? ` (${timezone})` : ''}.</li>
        <li><b>Miss a full day and the streak goes back to 0.</b> Your best streak is kept.</li>
        <li><b>Badges unlock</b> at 3, 7, 14, 30, 60, 100, and 365 days.</li>
      </ul>
    </details>
  );
}

function AccountPrompt({ openLogin }: { openLogin: () => void }) {
  return (
    <div className="stx-layout">
      <section className="stx-panel stx-hero stx-guest" aria-labelledby="stx-guest-title">
        <PixelFlame />
        <div className="stx-hero-content">
          <p className="stx-kicker"><Flame size={14} aria-hidden="true" /> Your study rhythm</p>
          <h2 id="stx-guest-title">Log in to start your streak</h2>
          <p>Do one small thing each day and Boardly will keep track.</p>
          <button type="button" className="stx-primary" onClick={openLogin}>Log in <ArrowUpRight size={17} aria-hidden="true" /></button>
        </div>
      </section>
      <section className="stx-panel stx-tasks" aria-labelledby="stx-guest-tasks">
        <p className="stx-kicker">Get started</p>
        <h2 id="stx-guest-tasks">Three ways to count a day</h2>
        <ul className="stx-task-list">
          {STREAK_TASKS.map(({ key, title, subtitle }) => {
            const Icon = TASK_ICONS[key];
            return <li key={key} className="stx-task-row"><span className="stx-icon"><Icon size={18} aria-hidden="true" /></span><span><strong>{title}</strong><small>{subtitle}</small></span></li>;
          })}
        </ul>
      </section>
      <StreakRules />
    </div>
  );
}

function useResetClock(todayKey: string, timezone: string) {
  const [label, setLabel] = useState(() => formatTimeLeftToday(new Date(), timezone));
  useEffect(() => {
    const update = () => setLabel(formatTimeLeftToday(new Date(), timezone));
    const onVisibility = () => { if (document.visibilityState === 'visible') update(); };
    update();
    const id = window.setInterval(update, 30_000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [todayKey, timezone]);
  return label;
}

/** Renders a supplied snapshot without reading or changing account data. */
export function StreakOverview({ snap, countedNow = false }: { snap: StreakSnapshot; countedNow?: boolean }) {
  const [badgeFilter, setBadgeFilter] = useState<'All' | 'Earned' | 'Remaining'>('All');
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const today = snap.days[snap.todayKey] || createEmptyDayDoc();
  const doneCount = today.doneCount;
  const current = snap.state.current;
  const best = Math.max(current, snap.state.best);
  const lostStreak = current === 0 ? snap.state.lostStreak : 0;
  const timeLeft = useResetClock(snap.todayKey, snap.tz);
  const timezone = (snap.tz.split('/').at(-1) ?? snap.tz).replaceAll('_', ' ');
  const historyReady = snap.historyStatus === 'ready';
  const message = !historyReady ? 'One activity a day counts toward your streak.'
    : doneCount === 3 ? 'Perfect day. You finished all three activities.'
    : doneCount > 0 ? 'Your day is counted. Anything else is a bonus.'
    : current > 0 ? `Finish one activity to keep your ${current}-day streak going.`
    : lostStreak > 0 ? `Your ${lostStreak}-day streak ended. Start a new one today.`
    : 'Finish one activity to start your streak today.';

  const calendar = useMemo(() => {
    if (!historyReady) return [];
    const date = dayKeyToNoonLocalDate(snap.todayKey);
    const previous = 28 + (date.getDay() + 6) % 7;
    return Array.from({ length: 35 }, (_, index) => {
      const key = addDaysToKey(snap.todayKey, index - previous);
      return {
        key,
        date: dayKeyToNoonLocalDate(key),
        future: index > previous,
        count: Math.max(0, Math.min(3, snap.days[key]?.doneCount || 0)),
      };
    });
  }, [historyReady, snap.todayKey, snap.days]);
  const week = useMemo(() => !historyReady ? [] : Array.from({ length: 7 }, (_, i) => {
    const key = addDaysToKey(snap.todayKey, i - 6);
    return { key, date: dayKeyToNoonLocalDate(key), count: snap.days[key]?.doneCount || 0 };
  }), [historyReady, snap.todayKey, snap.days]);
  const unlocked = new Set(STREAK_MILESTONES.filter((m) => current >= m.days || snap.state.unlocked.includes(m.days)).map((m) => m.days));
  const visibleBadges = STREAK_MILESTONES.filter(m =>
    badgeFilter === 'All' || unlocked.has(m.days) === (badgeFilter === 'Earned')
  );
  const next = STREAK_MILESTONES.find((m) => !unlocked.has(m.days));

  const selectedDate = calendar.find((entry) => entry.key === selectedDay && !entry.future);
  const activeDays = calendar.filter((entry) => !entry.future && entry.count > 0).length;
  const securedToday = historyReady && doneCount > 0;

  return (
    <div className="stx-layout stx-overview" data-history-ready={historyReady}>
      <section className={`stx-panel stx-hero${countedNow ? ' stx-counted-now' : ''}`} aria-labelledby="stx-current">
        <div className="stx-hero-lead">
          <div className="stx-hero-content">
            <p className="stx-kicker">{current === 0 && best > 0 ? <img src="/bodi-missed.webp" alt="" width={32} height={32} className="inline-block shrink-0 align-middle" /> : <Flame size={14} aria-hidden="true" />} Current streak</p>
            <h2 id="stx-current"><strong>{current}</strong> <span>{current === 1 ? 'day' : 'days'}</span></h2>
            <p className="stx-best">Personal best · {best} {best === 1 ? 'day' : 'days'}</p>
            {historyReady && <span className="stx-day-state" data-secured={securedToday}>
              {securedToday ? <Check size={15} aria-hidden="true" /> : <Clock3 size={15} aria-hidden="true" />}
              {securedToday ? 'Counted today' : 'Not counted today'}
            </span>}
            <p className="stx-message" aria-live="polite">{message}</p>
            {historyReady && !securedToday && <Link className="stx-primary" to={TASK_LINKS.mcq}>Practice MCQs</Link>}
          </div>
          <PixelFlame />
        </div>
          {next && (
            <div className="study-goal">
              <span>Next · {milestoneName(next)}</span>
              <strong>{next.days - current} {next.days - current === 1 ? 'day' : 'days'} to go</strong>
              <progress aria-label={`Days toward ${milestoneName(next)}`} value={current} max={next.days} />
            </div>
          )}
          {historyReady && <ul className="stx-week" aria-label="Last seven days">
            {week.map(({ key, date, count }) => (
              <li key={key} aria-current={key === snap.todayKey ? 'date' : undefined}>
                <time dateTime={key}>
                  <span aria-hidden="true">{weekdayFormatter.format(date)}</span>
                  <span className={`stx-week-dot${count > 0 ? ' is-complete' : ''}`} aria-hidden="true">
                    {count > 0 ? <Check size={15} /> : date.getDate()}
                  </span>
                  <span className="sr-only">{displayDate(date)}: {activitiesLabel(count)}{key === snap.todayKey ? ' (today)' : ''}</span>
                </time>
              </li>
            ))}
          </ul>}
      </section>

      <dl className="stx-metrics" aria-label="Streak summary">
        <div className="stx-panel"><dt><Clock3 size={17} aria-hidden="true" /> Daily reset · {timezone}</dt><dd>{timeLeft}</dd></div>
      </dl>

      {snap.historyStatus === 'loading' && <StreakLoadingSkeleton historyOnly />}
      {historyReady && <>
        <section className="stx-panel stx-tasks" aria-labelledby="stx-today">
          <div className="stx-section-top"><p className="stx-kicker">Daily activity</p><span className="stx-chip">{doneCount} / 3 done</span></div>
          <h2 id="stx-today">Today’s activities</h2>
          <p className="stx-note">Any one counts. Boardly checks them off automatically.</p>
          <ul className="stx-task-list">
            {STREAK_TASKS.map((task) => {
              const Icon = TASK_ICONS[task.key];
              const value = Math.max(0, Math.min(task.goal, today[task.key]));
              const complete = value === task.goal;
              return (
                <li key={task.key} className={`stx-task-row${complete ? ' is-complete' : ''}`}>
                  <span className="stx-icon"><Icon size={18} aria-hidden="true" /></span>
                  <div className="stx-task-main">
                    <strong>{task.title}</strong>
                    <small>{complete ? 'Completed' : task.goal > 1 ? `${value} / ${task.goal}` : task.subtitle}</small>
                    {task.goal > 1 && <progress aria-label="MCQs solved today" value={value} max={task.goal} />}
                  </div>
                  {complete ? <span className="stx-task-state"><Check size={17} aria-hidden="true" /><span className="sr-only">Complete</span></span>
                    : <Link className="stx-task-link" to={TASK_LINKS[task.key]} aria-label={TASK_ACTIONS[task.key]} title={TASK_ACTIONS[task.key]}><ArrowUpRight size={18} aria-hidden="true" /></Link>}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="stx-panel stx-calendar" aria-labelledby="stx-calendar">
          <div className="stx-section-top"><p className="stx-kicker"><CalendarDays size={15} aria-hidden="true" /> Activity calendar</p><span className="stx-chip">{displayDate(calendar[0]!.date)} to {displayDate(dayKeyToNoonLocalDate(snap.todayKey))}</span></div>
          <h2 id="stx-calendar">Your consistency</h2>
          <p className="stx-note">Last five weeks. Select a day to see its recorded activity.</p>
          <div className="stx-calendar-head" aria-hidden="true">{WEEK.map((day) => <span key={day}>{day}</span>)}</div>
          <ul className="stx-calendar-grid" aria-label="Daily activity by date">
            {calendar.map(({ key, date, future, count }) => future
              ? <li key={key} className="stx-date is-future" aria-hidden="true" />
              : <li key={key} className="stx-date" data-activity-level={count} aria-current={key === snap.todayKey ? 'date' : undefined}>
                <button className="stx-date-button" type="button" aria-pressed={selectedDay === key}
                  onClick={() => setSelectedDay((previous) => previous === key ? null : key)}>
                <time dateTime={key} title={`${displayDate(date)}: ${activitiesLabel(count)}`}>
                  <span aria-hidden="true">{date.getDate()}</span>
                  <small aria-hidden="true">{count > 0 ? Array.from({ length: count }, () => '•').join('') : '·'}</small>
                  <span className="sr-only">{displayDate(date)}: {activitiesLabel(count)}{key === snap.todayKey ? ' (today)' : ''}</span>
                </time>
                </button>
              </li>)}
          </ul>
          {selectedDate && <p className="stx-calendar-detail" role="status">
            <strong>{displayDate(selectedDate.date)}:</strong> {activitiesLabel(selectedDate.count)}.
          </p>}
          <div className="stx-legend" aria-label="Calendar intensity: zero to three completed activities">
            <span>No activity</span><i /><i /><i /><i /><span>All 3</span>
          </div>
          <p className="stx-active-days"><span>Recorded active days</span><strong>{activeDays} / {calendar.filter((day) => !day.future).length}</strong></p>
        </section>
      </>}

      <section className="stx-panel stx-badges" aria-labelledby="stx-badges">
        <h2 id="stx-badges"><span className="inline-flex items-center gap-2"><Trophy size={18} aria-hidden="true" /> Study milestones</span></h2>
        {next ? (
          <div className="stx-next">
            <p className="stx-kicker">Next milestone</p>
            <strong>{milestoneName(next)}</strong>
            <progress aria-label={`Current streak toward ${milestoneName(next)}`} value={current} max={next.days} />
            <small>{current} / {next.days} days</small>
          </div>
        ) : <p className="stx-note">You’ve unlocked every streak badge.</p>}
        <div role="group" dir="ltr" aria-label="Filter milestones" className="relative my-3 grid grid-cols-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-1">
          <span aria-hidden="true" className="absolute inset-y-1 left-1 rounded-xl bg-[var(--accent)] motion-safe:transition-transform motion-safe:duration-300"
            style={{ width: 'calc((100% - 0.5rem) / 3)', transform: `translateX(${badgeFilter === 'All' ? 0 : badgeFilter === 'Earned' ? 100 : 200}%)` }} />
          {(['All', 'Earned', 'Remaining'] as const).map(label => (
            <button key={label} type="button" aria-pressed={badgeFilter === label} onClick={() => setBadgeFilter(label)}
              className={`relative flex min-h-12 min-w-0 flex-col items-center justify-center rounded-xl text-xs font-semibold ${badgeFilter === label ? 'text-white' : 'text-[var(--text)]'}`}>
              <span className="max-w-full [overflow-wrap:anywhere]">{label}</span>
              <span className="tabular-nums">{label === 'All' ? STREAK_MILESTONES.length : label === 'Earned' ? unlocked.size : STREAK_MILESTONES.length - unlocked.size}</span>
            </button>
          ))}
        </div>
        {!visibleBadges.length && badgeFilter === 'Earned' && <p role="status" className="stx-note">Your first badge will appear here when you reach its streak goal.</p>}
        <ul className="stx-badge-grid">
          {visibleBadges.map(m => {
            const earned = unlocked.has(m.days);
            const upcoming = m.days === next?.days;
            return <li key={m.days} className={`stx-badge${earned ? ' is-earned' : upcoming ? ' is-next' : ''}`}>
              <span className="stx-badge-mark">{earned ? <Check size={16} aria-hidden="true" /> : m.days}</span>
              <div><strong>{milestoneName(m)}</strong><small>{m.days === 365 ? '1 year' : `${m.days} days`} · {earned ? 'Earned' : upcoming ? 'Next' : 'Locked'}</small></div>
            </li>;
          })}
        </ul>
      </section>
      <StreakRules timezone={timezone} />
    </div>
  );
}

export function StreaksPage() {
  const { user, profileLoading, authStatus, isGuest } = useAuth();
  const { openSignInModal } = useAuthGate();
  const handleBack = useSmartBack();
  const uid = user?.uid;
  const authenticated = isUserAuthenticated(user, profileLoading, authStatus) && Boolean(uid) &&
    !isGuest && !uid?.startsWith('guest_');
  const waitingForAuth = profileLoading || authStatus === 'loading';
  const [accountSnap, setAccountSnap] = useState<{ uid: string; value: StreakSnapshot } | null>(null);
  const [toast, setToast] = useState<{ uid: string; badge: StreakMilestone } | null>(null);
  const lastEvent = useRef<number | null>(null);
  const [countedDay, setCountedDay] = useState<{ uid: string; day: string; id: number } | null>(null);

  useEffect(() => {
    if (!authenticated || !uid) return;
    lastEvent.current = null;
    return subscribeUserStreak(uid, (value) => setAccountSnap({ uid, value }));
  }, [authenticated, uid]);

  const snap = authenticated && accountSnap?.uid === uid ? accountSnap?.value : null;
  const event = snap?.lastEvent;
  const todayKey = snap?.todayKey;
  useEffect(() => {
    if (!uid || !event || event.id === lastEvent.current) return;
    lastEvent.current = event.id;
    const badge = event.newlyUnlocked.at(-1);
    if (badge) setToast({ uid, badge });
    if (event.dayJustCounted && todayKey) setCountedDay({ uid, day: todayKey, id: event.id });
  }, [event, todayKey, uid]);
  useEffect(() => {
    if (!countedDay) return;
    const id = window.setTimeout(() => setCountedDay(null), 350);
    return () => window.clearTimeout(id);
  }, [countedDay]);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3400);
    return () => window.clearTimeout(id);
  }, [toast]);

  return (
    <div className="stk-root stx-root" data-streak-redesign>
      <PageMeta title="Boardly Study Streak" description="Track your daily Boardly study streak across doubts, MCQs, and shared notes." noindex={true} />
      <main className="stx-wrap">
        <header className="stx-header">
          <button className="stx-back" type="button" aria-label="Back" onClick={handleBack}><ChevronLeft size={22} aria-hidden="true" /></button>
          <h1>Study streak</h1>
        </header>
        {snap?.syncPending && !snap.error && !snap.readOnly && (
          <div className="stx-status" role="status">
            <span>Streak update pending.</span>
            <button type="button" className="stx-task-link" onClick={() => { if (uid) void flushOfflineQueue(uid); }}>
               Retry
            </button>
          </div>
        )}
        {snap?.error && <div className="stx-status" role="alert"><span>{snap.error}</span><button type="button" className="stx-task-link" onClick={() => { if (uid) retryUserStreakLoad(uid); }}> Retry</button></div>}
        {snap?.readOnly && !snap.error && (
          <div className="stx-status" role="status">
            <span>Showing saved streak details. New activity may not sync right now.</span>
            <button type="button" className="stx-task-link" onClick={() => { if (uid) retryUserStreakLoad(uid); }}> Retry</button>
          </div>
        )}
        {snap?.summaryReady && snap.historyStatus !== 'ready' && !(snap.readOnly && snap.historyStatus === 'loading') && (
          <div className="stx-status" role={snap.historyStatus === 'unavailable' ? 'alert' : 'status'}>
            {snap.historyStatus === 'loading' ? 'Loading recent activity…' : <>
              <span>Couldn’t load recent activity.</span>
              <button type="button" className="stx-task-link" onClick={() => { if (uid) retryUserStreakLoad(uid); }}> Retry</button>
            </>}
          </div>
        )}
        {(!snap?.summaryReady && waitingForAuth) || (authenticated && (!snap || (!snap.summaryReady && snap.loading))) ?
          null
          : snap?.summaryReady && authenticated ? <StreakOverview snap={snap} countedNow={countedDay?.uid === uid && countedDay?.day === snap.todayKey} />
          : authenticated ? <StreakRules />
          : <AccountPrompt openLogin={() => openSignInModal('start your streak', STREAK_ROUTE)} />}
        <AdSlot slotId="features_mid" instanceKey="streaks-mobile" wrapperClassName="mt-4 lg:hidden" />
      </main>
      {authenticated && toast?.uid === uid && typeof document !== 'undefined' && createPortal(
        <div className="stx-toast" role="status"><img src="/bodi-celebrate.webp" alt="" width={42} height={42} className="inline-block shrink-0 align-middle" /><span><strong>{toast && milestoneName(toast.badge)}</strong><small>Streak badge unlocked</small></span></div>, document.body,
      )}
    </div>
  );
}

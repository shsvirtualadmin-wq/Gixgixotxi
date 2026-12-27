import { memo, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpenCheck, ChevronLeft, ChevronRight, Clock3, Trophy } from 'lucide-react';
import { routes } from '@/utils/routes';
import { formatLiveCountdown, formatPktDateTime, getServerNowMs } from '@/utils/grandLineSchedule';
import { getUpNextArenaSchedule } from './upNextArenaSchedule';
import { dashboardArenaQuery } from './dashboardArenaQuery';
import type { D1WeakChapterItem } from '@/services/universityMcqService';
import { getNextStudyAction } from './nextStudyAction';
import './dashboardNextPractice.css';

const NO_COMPLETED_TESTS: ReadonlySet<string> = new Set();

const START_REMINDER_MS = 15 * 60 * 1000;

function ArenaStartReminder({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.ceil((startedAt + START_REMINDER_MS - now) / 1000));
  const countdown = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  useEffect(() => {
    if (!seconds) return;
    const next = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(next);
  }, [now, seconds]);

  return <div className="db-arena-toast-timing" title="No closing time set">
    <span>Start reminder<span className="sr-only">, not a deadline</span></span>
    <strong>{seconds ? countdown : 'Anytime'}</strong>
  </div>;
}

function FloatingArenaNotice({ children, onDismiss }: { children: ReactNode; onDismiss: () => void }) {
  const last = useRef<ReactNode>(null);
  const [entered, setEntered] = useState(false);
  const [, clearExit] = useReducer((tick: number) => tick + 1, 0);
  const hasContent = Boolean(children);
  const exiting = !hasContent;
  const finishExit = () => {
    if (!last.current) return;
    last.current = null;
    clearExit();
  };

  useLayoutEffect(() => {
    if (children) last.current = children;
  }, [children]);

  useEffect(() => {
    if (!hasContent) {
      setEntered(false);
      if (!last.current) return;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        document.documentElement.matches('.smooth-mode, .low-fx, [data-smooth-mode="true"], [data-low-fx="true"]');
      const timeout = window.setTimeout(finishExit, reduced ? 0 : 860);
      return () => window.clearTimeout(timeout);
    }
    let second = 0;
    const first = window.requestAnimationFrame(() => {
      second = window.requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      window.cancelAnimationFrame(first);
      window.cancelAnimationFrame(second);
    };
  }, [hasContent]);

  if (typeof document === 'undefined' || (!children && !last.current)) return null;
  return createPortal(
    <section
      className="db-arena-spotlight"
      id="db-arena-floating-alert"
      aria-labelledby="db-arena-notice-title"
      aria-hidden={exiting || undefined}
      ref={element => { if (element) element.inert = exiting; }}
      data-open={hasContent && entered}
      onTransitionEnd={event => {
        if (exiting && event.target === event.currentTarget && event.propertyName === 'opacity') finishExit();
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && !exiting) {
          event.stopPropagation();
          onDismiss();
        }
      }}
    >
      {children || last.current}
    </section>,
    document.body,
  );
}

interface DashboardCoPilotProps {
  weakChapters: readonly D1WeakChapterItem[];
  questionsSolved: number;
  viewerUid?: string | null;
  viewerReady?: boolean;
  onPractice: () => void;
  onPracticeTopic: (topic: D1WeakChapterItem) => void;
}

export const DashboardCoPilot = memo(function DashboardCoPilot({
  weakChapters,
  questionsSolved,
  viewerUid,
  viewerReady = true,
  onPractice,
  onPracticeTopic,
}: DashboardCoPilotProps) {
  const [expanded, setExpanded] = useState(true);
  const [reminderStart, setReminderStart] = useState<number | null>(null);
  const focusReturn = useRef<HTMLSpanElement>(null);
  const [selectedTestId, setSelectedTestId] = useState<string | null>(null);
  const [clockRevision, refreshClock] = useReducer((tick: number) => tick + 1, 0);
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || !document.hidden);
  const publicTests = useQuery({
    ...dashboardArenaQuery,
    refetchInterval: 45_000,
    refetchOnWindowFocus: true,
  });
  const now = getServerNowMs();
  const publicSchedule = getUpNextArenaSchedule(publicTests.data ?? [], NO_COMPLETED_TESTS, now);
  const hasPublicLive = publicSchedule.live.length > 0;
  const attempts = useQuery({
    queryKey: ['dashboard-up-next-arena-attempts', viewerUid],
    queryFn: async () => (await import('@/services/ambassadorTestService')).getMyTestAttempts(),
    enabled: viewerReady && Boolean(viewerUid) && hasPublicLive,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const completed = useMemo(
    () => new Set(attempts.data?.map(attempt => attempt.testId) ?? []),
    [attempts.data],
  );
  const { live, nextUpdateMs } = completed.size > 0
    ? getUpNextArenaSchedule(publicTests.data ?? [], completed, now)
    : publicSchedule;
  const waitingForPublic = publicTests.isPending ||
    (!hasPublicLive && publicTests.isStale && publicTests.isFetching && !publicTests.isFetchedAfterMount);
  const waitingForAttempts = hasPublicLive && (!viewerReady ||
    (Boolean(viewerUid) && attempts.isPending && !attempts.isPaused));

  useEffect(() => {
    if (nextUpdateMs === null || !visible) return;
    const timeout = window.setTimeout(refreshClock, Math.min(2_147_000_000, Math.max(1, nextUpdateMs - getServerNowMs())));
    return () => window.clearTimeout(timeout);
  }, [nextUpdateMs, visible, clockRevision]);

  useEffect(() => {
    const update = () => {
      setVisible(!document.hidden);
      if (!document.hidden) refreshClock();
    };
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  const activeIndex = Math.max(0, live.findIndex(({ test }) => test.id === selectedTestId));
  const showStartReminder = !waitingForPublic && !waitingForAttempts && expanded && live[activeIndex]?.closesAt === null;
  useEffect(() => {
    if (showStartReminder) setReminderStart(previous => previous ?? Date.now());
  }, [showStartReminder]);

  const waiting = waitingForPublic || waitingForAttempts;
  const selected = waiting ? undefined : live[activeIndex];
  const dismiss = () => {
    setExpanded(false);
    if (document.activeElement?.closest('#db-arena-floating-alert')) {
      focusReturn.current?.focus({ preventScroll: true });
    }
  };
  let notice: ReactNode = null;
  if (selected && expanded) {
    const index = activeIndex;
    const { test, closesAt } = selected;
    const showAdjacent = (offset: number) => {
      setSelectedTestId(live[(index + offset + live.length) % live.length].test.id);
    };
    notice = (
      <>
        <div className="db-arena-toast-primary">
          <span className="db-arena-toast-icon" aria-hidden="true"><Trophy size={19} /></span>
          <div className="db-arena-toast-copy" key={test.id}>
            <div className="db-arena-toast-eyebrow">
              <span>Arena</span>
              <span className="db-arena-toast-live"><span className="db-arena-toast-dot" />Live now</span>
            </div>
            <h2 id="db-arena-notice-title">
              <Link to={routes.grandLineTest(test.id, test.title)} className="db-arena-toast-link" title={test.title}>
                <span>{test.title}</span><ArrowRight size={15} aria-hidden="true" />
              </Link>
            </h2>
          </div>
          <button type="button" className="db-arena-spotlight-close" aria-label="Dismiss Arena alert" onClick={dismiss}>
            <span>Hide</span>
          </button>
        </div>
        <footer className="db-arena-spotlight-footer">
          <div className="db-arena-spotlight-time">
            <Clock3 size={15} aria-hidden="true" />
            {closesAt !== null ? (
              <div className="db-arena-toast-timing">
                <span>Closes in</span>
                <time dateTime={new Date(closesAt).toISOString()} title={`Closes ${formatPktDateTime(closesAt)}. Answers lock at closing.`}>
                  {formatLiveCountdown(closesAt, now, true)}
                </time>
              </div>
            ) : reminderStart !== null ? <ArenaStartReminder startedAt={reminderStart} /> : (
              <div className="db-arena-toast-timing" title="No closing time set">
                <span>Start reminder<span className="sr-only">, not a deadline</span></span><strong>15:00</strong>
              </div>
            )}
            {test.durationMinutes > 0 && <span className="sr-only">{test.durationMinutes} minutes per attempt.</span>}
          </div>
              {live.length > 1 && (
                <nav aria-label="Live Arena mocks" className="db-arena-spotlight-pager">
                  <button type="button" aria-label="Previous live mock" onClick={() => showAdjacent(-1)}>
                    <ChevronLeft size={18} aria-hidden="true" />
                  </button>
                  <span aria-live="polite">{index + 1} of {live.length}</span>
                  <button type="button" aria-label="Next live mock" onClick={() => showAdjacent(1)}>
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </nav>
              )}
            </footer>
      </>
    );
  }

  const action = getNextStudyAction(weakChapters, questionsSolved);
  const target = action.kind === 'topic' ? action.topic : null;
  const title = target?.topic || 'Continue practice';
  const summary = target
    ? `${target.subject} · ${target.accuracy}% across ${target.answered} answers`
    : action.kind === 'practice' && action.first
      ? 'Pick an exam or topic for your first practice set.'
      : 'Choose a focused set or a full university mock.';
  return (
    <>
      <span ref={focusReturn} className="sr-only" tabIndex={-1}>Dashboard</span>
      <FloatingArenaNotice onDismiss={dismiss}>{notice}</FloatingArenaNotice>
      {waiting ? (
        <section className="db-c db-next-practice db-next-practice-loading" aria-label="Up next" aria-busy="true" data-boardly-motion-static>
          <span className="db-next-practice-loading-label">Up next</span>
          <span role="status">{publicTests.isPaused ? 'Waiting for a connection…' : 'Checking live mocks…'}</span>
        </section>
      ) : !selected ? (
    <section className="db-c db-next-practice" aria-labelledby="db-next-practice-title">
      <div className="db-next-practice-marker" aria-hidden="true"><BookOpenCheck size={21} /></div>
      <div className="db-next-practice-copy">
        <span>{target ? 'Recommended next' : 'Up next'}</span>
        <h2 id="db-next-practice-title">{title}</h2>
        <p>{summary}</p>
      </div>
      <button type="button" className="db-next-practice-button"
        onClick={() => target ? onPracticeTopic(target) : onPractice()}>
        {target ? 'Practice this topic' : 'Open practice'} <ArrowRight aria-hidden="true" size={17} />
      </button>
    </section>
      ) : null}
    </>
  );
});

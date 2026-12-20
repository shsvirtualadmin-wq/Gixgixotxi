import { memo, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpenCheck, ChevronLeft, ChevronRight, Clock3, Trophy, X } from 'lucide-react';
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

  return <div>
    <span>Start reminder · not a deadline</span>
    <strong>{seconds ? countdown : 'Start when ready'}</strong>
  </div>;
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
  const reopen = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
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

  // A request that has not settled is not evidence that there are no live tests.
  if (waitingForPublic || waitingForAttempts) {
    return (
      <section className="db-c db-next-practice db-next-practice-loading" aria-label="Up next" aria-busy="true" data-boardly-motion-static>
        <span className="db-next-practice-loading-label">Up next</span>
        <span role="status">{publicTests.isPaused ? 'Waiting for a connection…' : 'Checking live mocks…'}</span>
      </section>
    );
  }

  if (live.length > 0) {
    const index = activeIndex;
    const { test, closesAt } = live[index];
    const showAdjacent = (offset: number) => {
      setSelectedTestId(live[(index + offset + live.length) % live.length].test.id);
    };
    return (
      <div className="db-arena-launch">
        <button
          type="button"
          ref={reopen}
          aria-expanded={expanded}
          aria-controls={expanded ? 'db-arena-floating-alert' : undefined}
          onClick={() => {
            setExpanded(value => !value);
            if (!expanded) window.requestAnimationFrame(() => close.current?.focus());
          }}
        >
          <Trophy size={17} aria-hidden="true" />
          <span>{live.length === 1 ? '1 live Arena mock' : `${live.length} live Arena mocks`}</span>
          <span className="db-arena-launch-action">{expanded ? 'Hide alert' : 'Show alert'}</span>
        </button>
        {expanded && typeof document !== 'undefined' && createPortal(
          <section className="db-arena-spotlight" id="db-arena-floating-alert" aria-labelledby="db-next-practice-title">
            <header className="db-arena-spotlight-header">
              <span className="db-arena-spotlight-brand"><Trophy size={17} aria-hidden="true" /> Boardly Arena</span>
              <span className="db-arena-spotlight-live">Live now</span>
              <button type="button" ref={close} className="db-arena-spotlight-close" aria-label="Dismiss Arena alert" onClick={() => {
                setExpanded(false);
                reopen.current?.focus({ preventScroll: true });
              }}><X size={19} aria-hidden="true" /></button>
            </header>
            <div className="db-arena-spotlight-feature" key={test.id}>
              <h2 id="db-next-practice-title">{test.title}</h2>
              <div className="db-arena-spotlight-time">
                <Clock3 size={20} aria-hidden="true" />
                {closesAt !== null ? (
                  <div>
                    <span>Mock closes in</span>
                    <time dateTime={new Date(closesAt).toISOString()} title={`Closes ${formatPktDateTime(closesAt)}`}>
                      {formatLiveCountdown(closesAt, now, true)}
                    </time>
                  </div>
                ) : reminderStart !== null ? <ArenaStartReminder startedAt={reminderStart} /> : (
                  <div><span>Start reminder · not a deadline</span><strong>15:00</strong></div>
                )}
              </div>
              <p>
                {closesAt !== null ? `Closes ${formatPktDateTime(closesAt)} · Answers lock at closing.` : 'No closing time set.'}
                {test.durationMinutes > 0 ? ` ${test.durationMinutes} min per attempt.` : ''}
              </p>
            </div>
            <footer className="db-arena-spotlight-footer">
              <Link to={routes.grandLineTest(test.id, test.title)} className="db-arena-spotlight-cta">
                View mock <ArrowRight size={17} aria-hidden="true" />
              </Link>
              {live.length > 1 && (
                <nav aria-label="Live Arena mocks" className="db-arena-spotlight-pager">
                  <button type="button" aria-label="Previous live mock" onClick={() => showAdjacent(-1)}>
                    <ChevronLeft size={18} aria-hidden="true" />
                  </button>
                  <span aria-live="polite">{index + 1} / {live.length}</span>
                  <button type="button" aria-label="Next live mock" onClick={() => showAdjacent(1)}>
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </nav>
              )}
            </footer>
          </section>,
          document.body,
        )}
      </div>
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
  );
});

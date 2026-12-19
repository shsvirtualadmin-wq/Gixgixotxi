import { memo, useEffect, useMemo, useReducer, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpenCheck, Trophy } from 'lucide-react';
import { routes } from '@/utils/routes';
import { formatLiveCountdown, formatPktDateTime, getServerNowMs } from '@/utils/grandLineSchedule';
import { getUpNextArenaSchedule } from './upNextArenaSchedule';
import type { D1WeakChapterItem } from '@/services/universityMcqService';
import { getNextStudyAction } from './nextStudyAction';
import './dashboardNextPractice.css';

const NO_COMPLETED_TESTS: ReadonlySet<string> = new Set();

interface DashboardCoPilotProps {
  weakChapters: readonly D1WeakChapterItem[];
  questionsSolved: number;
  viewerUid?: string | null;
  onPractice: () => void;
  onPracticeTopic: (topic: D1WeakChapterItem) => void;
}

export const DashboardCoPilot = memo(function DashboardCoPilot({
  weakChapters,
  questionsSolved,
  viewerUid,
  onPractice,
  onPracticeTopic,
}: DashboardCoPilotProps) {
  const [expanded, setExpanded] = useState(false);
  const [clockRevision, refreshClock] = useReducer((tick: number) => tick + 1, 0);
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || !document.hidden);
  const publicTests = useQuery({
    queryKey: ['dashboard-up-next-arena'],
    queryFn: async () => (await import('@/services/ambassadorTestService')).getAllPublicGrandLineTests(),
    staleTime: 30_000,
    refetchInterval: 45_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const now = getServerNowMs();
  const publicSchedule = getUpNextArenaSchedule(publicTests.data ?? [], NO_COMPLETED_TESTS, now);
  const hasPublicLive = publicSchedule.live.length > 0;
  const attempts = useQuery({
    queryKey: ['dashboard-up-next-arena-attempts', viewerUid],
    queryFn: async () => (await import('@/services/ambassadorTestService')).getMyTestAttempts(),
    enabled: Boolean(viewerUid) && hasPublicLive,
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
  const waitingForAttempts = Boolean(viewerUid && hasPublicLive && attempts.isPending && !attempts.isPaused);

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

  if (live.length > 0 && !waitingForAttempts) {
    const shown = expanded ? live : live.slice(0, 2);
    return (
      <section className="db-c db-next-practice db-next-arena" aria-labelledby="db-next-practice-title">
        <div className="db-next-practice-marker" aria-hidden="true"><Trophy size={21} /></div>
        <div className="db-next-practice-copy">
          <span>Up next · Live now</span>
          <h2 id="db-next-practice-title">Arena mock tests</h2>
          <p>{live.length} {live.length === 1 ? 'test' : 'tests'} available to join</p>
        </div>
        <ul className="db-next-arena-list">
          {shown.map(({ test, closesAt }) => (
            <li key={test.id}>
              <Link to={routes.grandLineTest(test.id, test.title)} className="db-next-arena-link">
                <div>
                  <strong>{test.title}</strong>
                  <small>
                    {closesAt !== null
                      ? <time dateTime={new Date(closesAt).toISOString()} title={`Closes ${formatPktDateTime(closesAt)}`}>
                        {formatLiveCountdown(closesAt, now, true)} left to join
                      </time>
                      : 'No closing time set'}
                    {test.durationMinutes > 0 ? ` · ${test.durationMinutes} min test` : ''}
                  </small>
                </div>
                <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
        {live.length > 2 && (
          <button type="button" className="db-next-arena-more" aria-expanded={expanded}
            onClick={() => setExpanded(value => !value)}>
            {expanded ? 'Show fewer tests' : `Show all ${live.length} live tests`}
          </button>
        )}
      </section>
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

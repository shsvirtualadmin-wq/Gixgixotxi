import { ProgramMatches } from './ProgramMatches';
import './aggregateCalculator.css';
import { AdmissionSwitch } from '@/components/layout/AdmissionSwitch';
import { MeritHistory } from './MeritHistory';
import { targetScore } from '@/utils/studyReview';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { slugifySegment } from '@/utils/routes';
import {
  ArrowLeft,
  Calculator,
  ChevronRight,
  Search,
  ExternalLink,
} from 'lucide-react';
import {
  admissionTracks,
  criterionPoints,
  entryTestCriterionIndex,
  type AdmissionRoute,
} from '@/constants/admissionAggregates';

const control =
  'mt-1 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-base text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]';
const panel =
  'rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7';

type ScoreDraft = {
  scores: { earned: string; total: string }[];
  target: string;
};

function ScoreForm({ route, trackId, draft, onChange }: {
  route: AdmissionRoute;
  trackId: string;
  draft?: ScoreDraft;
  onChange: (next: ScoreDraft) => void;
}) {
  const { scores, target } = draft ?? {
    scores: route.criteria.map(() => ({ earned: '', total: '' })),
    target: '',
  };
  const points = scores.map(({ earned, total }, i) =>
    criterionPoints(route.criteria[i], earned, total),
  );
  const goal = targetScore(route, points, Number(target));
  const hasEntryTest = entryTestCriterionIndex(route) >= 0;
  const complete = points.every((p) => p !== null);
  function update(index: number, field: 'earned' | 'total', value: string) {
    onChange({
      target,
      scores: scores.map((row, i) => i === index ? { ...row, [field]: value } : row),
    });
  }
  return (
    <div className="grid gap-4 md:grid-cols-[3fr_2fr] md:items-start">
      <section className={panel}>
        <h2 className="text-xl font-bold">Enter your scores</h2>
        <div className="flex items-center justify-between gap-3 text-sm">
          <span role="status">{points.filter(p => p !== null).length} of {points.length} scores complete</span>
          <button type="button" className="min-h-11 font-semibold underline" onClick={() => {
            onChange({ scores: route.criteria.map(() => ({ earned: '', total: '' })), target: '' });
          }}>Clear scores</button>
        </div>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          {hasEntryTest
            ? 'Enter your school marks and totals as printed. Entrance tests and other assessments use the score scale shown.'
            : 'Enter your school marks and totals as printed. This route does not require an entry test.'}
        </p>
        {route.criteria.map(([label, weight, scale], i) => {
          const { earned, total } = scores[i];
          const invalid = Boolean(
            earned && (scale || total) && points[i] === null,
          );
          const errorId = 'score-error-' + i;
          const scaleId = 'score-scale-' + i;
          const earnedLabel =
            scale?.kind === 'percentile'
              ? 'Reported percentile'
              : scale?.kind === 'percentage'
                ? 'Result percentage'
                : scale?.kind === 'scaled'
                  ? 'Official score'
                  : 'Obtained marks';
          return (
            <fieldset key={label} className="mt-5 min-w-0">
              <legend className="font-semibold">
                {label}{' '}
                <span className="text-sm text-[var(--accent-text)]">
                  {' '}
                  · {weight}%
                </span>
              </legend>
              <div className="mt-1 grid grid-cols-2 items-end gap-3">
                <label className="text-sm text-[var(--text-muted)]">
                  {earnedLabel}
                  <input
                    className={control}
                    type="number"
                    inputMode={scale?.step ? "numeric" : "decimal"}
                    step={scale?.step ?? "any"}
                    min={scale?.min ?? 0}
                    max={scale?.max}
                    aria-invalid={invalid}
                    aria-describedby={
                      [scale && scaleId, invalid && errorId]
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                    value={earned}
                    onChange={(e) => update(i, 'earned', e.target.value)}
                  />
                </label>
                {scale ? (
                  <div
                    id={scaleId}
                    className="text-sm text-[var(--text-muted)]"
                  >
                    <a
                      href={scale.source}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-2"
                    >
                      Fixed scale
                    </a>
                    <div className="mt-1 flex min-h-11 items-center rounded-xl border border-[var(--border)] px-3 font-semibold tabular-nums text-[var(--text)]">
                      {scale.kind === 'percentage'
                        ? '0–100%'
                        : scale.kind === 'percentile'
                          ? '0–100'
                          : '/ ' + scale.max}
                    </div>
                  </div>
                ) : (
                  <label className="text-sm text-[var(--text-muted)]">
                    Total marks
                    <input
                      className={control}
                      type="number"
                      inputMode="decimal"
                      step="any"
                      aria-invalid={invalid}
                      aria-describedby={invalid ? errorId : undefined}
                      value={total}
                      onChange={(e) => update(i, 'total', e.target.value)}
                    />
                  </label>
                )}
              </div>
              {invalid && (
                <p
                  id={errorId}
                  className="mt-2 text-sm text-[var(--accent-text)]"
                >
                  {scale
                    ? 'Enter a score from ' +
                      scale.min +
                      ' to ' +
                      scale.max +
                      (scale.step && scale.step > 1 ? ' in increments of ' + scale.step : '') +
                      '.'
                    : 'Use a positive total and a score between zero and that total.'}
                </p>
              )}
            </fieldset>
          );
        })}
      </section>
      <section className={panel} aria-label="Calculation result">
        <h2 className="font-semibold">Your estimated aggregate</h2>
        <output
          aria-live="polite"
          className="my-3 block text-4xl font-bold tabular-nums text-[var(--accent-text)]"
        >
          {complete
            ? points.reduce((sum, n) => sum + (n ?? 0), 0).toFixed(2) + '%'
            : '—'}
        </output>
        <p className="text-sm text-[var(--text-muted)]">
          {complete
            ? 'Weighted contribution to your score out of 100'
            : 'Complete all scores to see your aggregate.'}
        </p>
        <dl className="mt-4 divide-y divide-[var(--border)]">
          {route.criteria.map(([label], i) => (
            <div
              key={label}
              className="flex justify-between gap-3 py-2 text-sm"
            >
              <dt>{label}</dt>
              <dd className="shrink-0 font-semibold tabular-nums">
                {points[i]?.toFixed(2) ?? '—'} pts
              </dd>
            </div>
          ))}
        </dl>
        {hasEntryTest && (
          <div className="mt-4 border-t border-[var(--border)] pt-4 text-sm">
            <label className="font-semibold">
              Your target aggregate (%)
              <input
                className={control}
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step="any"
                placeholder="Optional"
                value={target}
                onChange={(e) => onChange({ scores, target: e.target.value })}
              />
            </label>
            <p className="mt-2 text-[var(--text-muted)]">
              Choose a personal goal. This is not an official cutoff.
            </p>
            {target && (
              <div aria-live="polite" className="mt-3 space-y-2">
                {!(+target > 0 && +target <= 100) ? (
                  'Enter a target above 0 and up to 100.'
                ) : !goal ? (
                  'Enter your other marks to calculate the score you need.'
                ) : goal.needed > goal.maximum ? (
                  'Even a maximum test score falls short. Try a lower target or another admission route.'
                ) : (
                  <>
                    {goal.gap !== null && (
                      <strong>
                        {goal.gap <= 1e-8
                          ? 'Target reached'
                          : Math.max(
                              0.01,
                              Math.ceil(goal.gap * 100 - 1e-8) / 100,
                            ) + ' percentage points to go'}
                      </strong>
                    )}
                    <p>
                      {goal.label} · Aim for at least {goal.needed}
                      {goal.kind === 'percentile'
                        ? ' percentile'
                        : goal.kind === 'percentage'
                          ? '%'
                          : ' / ' + goal.maximum}{' '}
                      with your other scores unchanged.
                    </p>
                    <a
                      className="inline-block py-2 font-semibold underline"
                      href="/dashboard/practice"
                    >
                      {goal.gap !== null && goal.gap <= 1e-8
                        ? 'Maintain your score with practice'
                        : 'Start targeted practice'}
                    </a>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </section>
      {complete && <ProgramMatches trackId={trackId} route={route} points={points as number[]} />}
    </div>
  );
}

function AdmissionTrackLogo({
  id,
  compact,
  fetchPriority = 'high',
}: {
  id: string;
  compact?: boolean;
  fetchPriority?: 'high' | 'auto' | 'low';
}) {
  const [loaded, setLoaded] = useState(false);
  const [useOriginal, setUseOriginal] = useState(false);
  const optimized = compact && !useOriginal;
  const src = `/pdf-bank-logos/${id}${optimized ? '-list.webp' : '.png'}`;

  return (
    <div
      aria-hidden="true"
      className={
        compact
          ? 'relative grid size-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-white p-1'
          : 'relative grid size-28 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white p-2 sm:size-36'
      }
    >
      {!loaded && <Calculator className="pointer-events-none absolute size-8 text-slate-400" />}
      <img
        key={src}
        ref={(image) => {
          if (image?.complete && image.naturalWidth > 0) setLoaded(true);
        }}
        src={src}
        alt=""
        width={176}
        height={176}
        decoding="async"
        loading="eager"
        fetchPriority={fetchPriority}
        className={`relative h-full w-full object-contain ${loaded ? '' : 'opacity-0'}`}
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(false);
          if (optimized) setUseOriginal(true);
        }}
      />
    </div>
  );
}

const portals: Record<string, [string, string][]> = {
  'nust-net': [
    ['NUST undergraduate portal', 'https://ugadmissions.nust.edu.pk/'],
  ],
  'fast-nuces': [['FAST applicant portal', 'https://admissions.nu.edu.pk/']],
  giki: [
    [
      'GIKI undergraduate admissions',
      'https://giki.edu.pk/admissions/admissions-undergraduates/',
    ],
  ],
  comsats: [['COMSATS admission portal', 'https://admissions.comsats.edu.pk/']],
  'uet-ecat': [
    ['UET Lahore admissions', 'https://admission.uet.edu.pk/'],
    ['Merit notices and downloads', 'https://admission.uet.edu.pk/downloads'],
  ],
  tcat: [
    [
      'UET Taxila merit announcements',
      'https://admissions.uettaxila.edu.pk/index.php',
    ],
  ],
  pieas: [
    [
      'PIEAS admission schedule',
      'https://admissions.pieas.edu.pk/Admissions/schedule.html',
    ],
  ],
  'air-university': [['Air University admissions', 'https://www.au.edu.pk/']],
  'bahria-university': [['Bahria University', 'https://www.bahria.edu.pk/']],
  'ned-university': [['NED University', 'https://www.neduet.edu.pk/']],
  nums: [['NUMS selection announcements', 'https://numspak.edu.pk/']],
  'iba-karachi': [
    ['IBA admissions · View Results', 'https://admissions.iba.edu.pk/'],
  ],
  'lums-lcat': [['LUMS admissions', 'https://admission.lums.edu.pk/']],
};
const entries = Object.entries(admissionTracks);
const subtitles: Record<string, string> = {
  'nust-net': 'NET · ACT · SAT',
  'uet-ecat': 'ECAT',
  tcat: 'TCAT',
  comsats: 'NTS NAT',
  'lums-lcat': 'LCAT',
  nums: 'MBBS · BDS',
};
export default function AggregateCalculatorPage() {
  const [params, setParams] = useSearchParams();
  // Keep marks in memory only, isolated by university and admission route.
  const [drafts, setDrafts] = useState<Record<string, ScoreDraft>>({});
  const [query, setQuery] = useState('');
  const id = params.get('track') || '';
  const trackId = Object.hasOwn(admissionTracks, id) ? id : '';
  const track = admissionTracks[trackId];
  const merit = !!track && !track.examOnly && params.get('view') === 'merit';
  const root = useRef<HTMLDivElement>(null);
  const selected = useRef('');
  useLayoutEffect(() => {
    if (trackId || selected.current) {
      const scroller = root.current?.closest('.student-scroll-viewport');
      if (scroller) scroller.scrollTop = 0;
      window.scrollTo(0, 0);
      if (!trackId)
        root.current
          ?.querySelector<HTMLElement>(
            '[data-track="' + selected.current + '"]',
          )
          ?.focus();
    }
    selected.current = trackId;
  }, [trackId, merit]);
  function destination(nextId: string) {
    const next = new URLSearchParams(params);
    next.delete('route');
    next.delete('view');
    next.delete('track');
    if (nextId) next.set('track', nextId);
    return { search: next.toString() ? '?' + next.toString() : '' };
  }
  const filtered = entries.filter(([key, item]) =>
    [key, item.name, subtitles[key], ...(item.routes || []).map((r) => r.label)]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const hasUniversityResults = filtered.some(([, row]) => !row.examOnly);
  if (!track)
    return (
      <div ref={root} className="boardly-dotted-surface w-full flex-1">
        <article className="mx-auto w-full max-w-2xl space-y-4 px-4 py-6 text-[var(--text)]">
          <h1 className="font-heading text-3xl font-bold">Choose a university</h1>
          <label className="flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 focus-within:border-[var(--accent)]">
            <Search size={20} aria-hidden />
            <input
              className="w-full min-w-0 min-h-12 bg-transparent text-base outline-none"
              type="search"
              placeholder="Search universities or exams"
              aria-label="Search universities or exams"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {[false, true].map((exams) => {
            const rows = filtered.filter(
              ([, item]) => !!item.examOnly === exams,
            );
            return (
              rows.length > 0 && (
                <section key={String(exams)} className="grid gap-3">
                  {exams && (
                    <h2 className="mt-4 text-xl font-bold">Other exams</h2>
                  )}
                  {rows.map(([key, item], index) => (
                    <Link
                      className="admission-card"
                      data-track={key}
                      key={key}
                      to={destination(key)}
                    >
                      <AdmissionTrackLogo
                        compact
                        id={key}
                        fetchPriority={
                          exams && hasUniversityResults ? 'low'
                            : index < 3 ? 'high'
                              : index < 6 ? 'auto' : 'low'
                        }
                      />
                      <span className="min-w-0 flex-1 border-s border-[var(--border)] ps-3 [overflow-wrap:anywhere]">
                        <strong className="block text-lg">
                          {item.name.split(' (')[0]}
                        </strong>
                        <span className="text-sm text-[var(--text-muted)]">
                          {subtitles[key] ||
                            (exams
                              ? 'Exam information'
                              : item.routes
                                ? 'Admission test'
                                : 'Admission criteria')}
                        </span>
                      </span>
                      <ChevronRight className="shrink-0" aria-hidden />
                    </Link>
                  ))}
                </section>
              )
            );
          })}
          {!filtered.length && (
            <p role="status">No matches. Try another university or exam.</p>
          )}
        </article>
      </div>
    );
  const routeIndex = Math.max(
    0,
    track.routes?.findIndex(
      (entry) => slugifySegment(entry.label) === params.get('route'),
    ) ?? 0,
  );
  const draftKey = trackId + ':' + routeIndex;
  const route = track.routes?.[routeIndex];
  function setRouteIndex(index: number) {
    const option = track.routes?.[index];
    if (!option) return;
    const next = new URLSearchParams(params);
    next.set('route', slugifySegment(option.label));
    setParams(next, { replace: true });
  }
  return (
    <div ref={root} className="boardly-dotted-surface w-full flex-1">
      <article className="mx-auto w-full max-w-4xl space-y-4 px-4 py-4 text-[var(--text)] sm:px-6">
        <AdmissionSwitch />
        <Link
          to={destination('')}
          replace
          className="inline-flex items-center gap-2 min-h-11 font-semibold"
        >
          <ArrowLeft size={18} /> All universities
        </Link>
        <header className="flex items-center gap-4">
          <AdmissionTrackLogo key={trackId} id={trackId} />
          <h1 className="min-w-0 break-words text-xl font-bold sm:text-3xl">
            {track.name}
          </h1>
        </header>
        {merit && (
          <section className={panel}>
            <MeritHistory key={trackId} trackId={trackId} />
            <h3 className="mt-5 font-bold">Official admissions resources</h3>
            <p className="my-3 text-sm text-[var(--text-muted)]">
              {trackId === 'mdcat'
                ? 'Check the admitting university for your province and college. PM&DC publishes the admission rules.'
                : 'Check your campus, program and admission session on the official site. Individual results may require sign-in.'}
            </p>
            {(
              portals[trackId] || [
                ['Official admission information', track.source],
              ]
            ).map(([label, url]) => (
              <a
                key={url}
                href={url}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-12 items-center justify-between gap-3 border-t border-[var(--border)] py-3 font-semibold text-[var(--accent-text)]"
              >
                {label}
                <ExternalLink className="shrink-0" size={17} />
              </a>
            ))}
          </section>
        )}
        <div hidden={merit}>
          <div className="space-y-4">
            <section className={panel}>
              <div className="grid min-w-0 gap-4">
                {track.routes && (
                  <label className="min-w-0 font-semibold">
                    Choose your admission route
                    <select
                      className={control}
                      value={routeIndex}
                      onChange={(e) => setRouteIndex(Number(e.target.value))}
                    >
                      {track.routes.map((r, i) => (
                        <option key={r.label} value={i}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {!route && (
                <p className="mt-4 font-semibold">
                  No fixed aggregate for this selection
                </p>
              )}
              {track.note && (
                <p className="mt-2 text-sm text-[var(--text-muted)]">
                  {track.note}
                </p>
              )}
              <a
                href={track.source}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[var(--accent-text)] underline"
              >
                {track.examOnly
                  ? 'Official exam information'
                  : 'Official admission criteria'}{' '}
                <ExternalLink size={14} />
              </a>
            </section>
            {route && (
              <ScoreForm
                key={draftKey}
                trackId={trackId}
                route={route}
                draft={drafts[draftKey]}
                onChange={(next) => setDrafts((prev) => ({ ...prev, [draftKey]: next }))}
              />
            )}
            <p className="pb-4 text-sm text-[var(--text-muted)]">
              Free, no account required. Your marks stay in this browser tab.
              Estimates don’t check admission eligibility or guarantee a seat.
            </p>
          </div>
        </div>
      </article>
    </div>
  );
}

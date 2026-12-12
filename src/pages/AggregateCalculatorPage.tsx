import { targetScore } from '@/utils/studyReview';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { slugifySegment } from '@/utils/routes';
import { Calculator, ExternalLink } from 'lucide-react';
import { admissionTracks, criterionPoints, type AdmissionRoute } from '@/constants/admissionAggregates';
import './aggregateCalculator.css';

const control = 'mt-1 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-base text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]';
const panel = 'rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7';

function ScoreForm({ route }: { route: AdmissionRoute }) {
  const [scores, setScores] = useState(() => route.criteria.map(() => ({ earned: '', total: '' })));
  const points = scores.map(({ earned, total }, i) => criterionPoints(route.criteria[i], earned, total));
  const [target,setTarget] = useState('');
  const goal = targetScore(route, points, Number(target));
  const complete = points.every(p => p !== null);
  function update(index: number, field: 'earned' | 'total', value: string) {
    setScores(previous => previous.map((row, i) => i === index ? { ...row, [field]: value } : row));
  }
  return <div className="grid gap-4 md:grid-cols-[3fr_2fr] md:items-start">
    <section className={panel}>
      <h2 className="text-xl font-bold">Your scores</h2>
      <p className="mt-1 text-sm text-[var(--text-muted)]">Enter your school marks and totals as printed. Entrance tests use the score scale shown.</p>
      {route.criteria.map(([label, weight, scale], i) => {
        const { earned, total } = scores[i];
        const invalid = Boolean(earned && (scale || total) && points[i] === null);
        const errorId = 'score-error-' + i;
        const scaleId = 'score-scale-' + i;
        const earnedLabel = scale?.kind === 'percentile' ? 'Reported percentile' :
          scale?.kind === 'percentage' ? 'Result percentage' : scale?.kind === 'scaled' ? 'Official score' : 'Obtained marks';
        return <fieldset key={label} className="mt-5 min-w-0">
          <legend className="font-semibold">{label} <span className="text-sm text-[var(--accent-text)]"> · {weight}%</span></legend>
          <div className="mt-1 grid grid-cols-2 items-end gap-3">
            <label className="text-sm text-[var(--text-muted)]">
              {earnedLabel}
              <input className={control} type="number" inputMode="decimal" step="any" min={scale?.min ?? 0}
                max={scale?.max} aria-invalid={invalid}
                aria-describedby={[scale && scaleId, invalid && errorId].filter(Boolean).join(' ') || undefined}
                value={earned} onChange={e => update(i, 'earned', e.target.value)} />
            </label>
            {scale ? <div id={scaleId} className="text-sm text-[var(--text-muted)]">
              <a href={scale.source} target="_blank" rel="noreferrer" className="underline underline-offset-2">Fixed scale</a>
              <div className="mt-1 flex min-h-11 items-center rounded-xl border border-[var(--border)] px-3 font-semibold tabular-nums text-[var(--text)]">
                {scale.kind === 'percentage' ? '0–100%' : scale.kind === 'percentile' ? '0–100' : '/ ' + scale.max}
              </div>
            </div> : <label className="text-sm text-[var(--text-muted)]">
              Total marks
              <input className={control} type="number" inputMode="decimal" step="any"
                aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined}
                value={total} onChange={e => update(i, 'total', e.target.value)} />
            </label>}
          </div>
          {invalid && <p id={errorId} className="mt-2 text-sm text-[var(--accent-text)]">{scale ? 'Enter a score from ' + scale.min + ' to ' + scale.max + '.' : 'Use a positive total and a score between zero and that total.'}</p>}
        </fieldset>;
      })}
    </section>
    <section className={panel} aria-label="Calculation result">
      <h2 className="font-semibold">Estimated aggregate</h2>
      <output aria-live="polite" className="my-3 block text-4xl font-bold tabular-nums text-[var(--accent-text)]">
        {complete ? points.reduce((sum, n) => sum + (n ?? 0), 0).toFixed(2) + '%' : '—'}
      </output>
      <p className="text-sm text-[var(--text-muted)]">{complete ? 'Weighted contribution to your score out of 100' : 'Complete all scores to see your aggregate.'}</p>
      <dl className="mt-4 divide-y divide-[var(--border)]">
        {route.criteria.map(([label], i) => <div key={label} className="flex justify-between gap-3 py-2 text-sm">
          <dt>{label}</dt><dd className="shrink-0 font-semibold tabular-nums">{points[i]?.toFixed(2) ?? '—'} pts</dd>
        </div>)}
      </dl>
      {route.criteria.some(c => c[2]) && <div className="mt-4 border-t border-[var(--border)] pt-4 text-sm">
        <label className="font-semibold">Your target aggregate (%)
          <input className={control} type="number" inputMode="decimal" min="0" max="100" step="any" placeholder="Optional" value={target} onChange={e => setTarget(e.target.value)} />
        </label>
        <p className="mt-2 text-[var(--text-muted)]">Choose a personal goal. This is not an official cutoff.</p>
        {target && <div aria-live="polite" className="mt-3 space-y-2">
          {!(+target > 0 && +target <= 100) ? 'Enter a target above 0 and up to 100.' : !goal ? 'Enter your other marks to calculate the score you need.' :
            goal.needed > goal.maximum ? 'Even a maximum test score falls short. Try a lower target or another admission route.' :
            <>
              {goal.gap !== null && <strong>{goal.gap <= 1e-8 ? 'Target reached' : Math.max(.01,Math.ceil(goal.gap * 100 - 1e-8) / 100) + ' percentage points to go'}</strong>}
              <p>{goal.label} · Aim for at least {goal.needed}{goal.kind === 'percentile' ? ' percentile' : goal.kind === 'percentage' ? '%' : ' / ' + goal.maximum} with your other scores unchanged.</p>
              <a className="inline-block py-2 font-semibold underline" href="/dashboard/practice">{goal.gap !== null && goal.gap <= 1e-8 ? 'Maintain your score with practice' : 'Start targeted practice'}</a>
            </>}
        </div>}
      </div>}
    </section>
  </div>;
}

function AdmissionTrackLogo({ id }: { id: string }) {
  const [unavailable, setUnavailable] = useState(false);

  return (
    <div className="grid size-32 shrink-0 place-items-center overflow-hidden rounded-2xl border border-[var(--border)] bg-white p-2 sm:size-44 sm:p-3">
      {unavailable ? (
        <Calculator aria-hidden className="size-10 text-[#a41524]" />
      ) : (
        <img
          src={`/pdf-bank-logos/${id}.png`}
          alt=""
          width={176}
          height={176}
          decoding="async"
          className="h-full w-full object-contain"
          onError={() => setUnavailable(true)}
        />
      )}
    </div>
  );
}

export default function AggregateCalculatorPage() {
  const [params, setParams] = useSearchParams();
  const requestedTrack = params.get('track') ?? '';
  const trackId = Object.hasOwn(admissionTracks, requestedTrack) ? requestedTrack : 'nust-net';
  const track = admissionTracks[trackId];
  const routeIndex = Math.max(0, track.routes?.findIndex((entry) => slugifySegment(entry.label) === params.get('route')) ?? 0);
  const route = track.routes?.[routeIndex];

  function setTrackId(id: string) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('track', id);
      next.delete('route');
      return next;
    });
  }

  function setRouteIndex(index: number) {
    const nextRoute = track.routes?.[index];
    if (!nextRoute) return;
    setParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('track', trackId);
      next.set('route', slugifySegment(nextRoute.label));
      return next;
    });
  }
  const entries = Object.entries(admissionTracks).sort(([, a], [, b]) => a.name.localeCompare(b.name));
  return <div className="boardly-dotted-surface w-full flex-1">
    <article className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 text-[var(--text)] sm:px-6">
      <header className="mb-6 flex items-center gap-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7">
        <Calculator aria-hidden className="size-12 shrink-0 rounded-xl bg-[var(--accent-soft)] p-2.5 text-[var(--accent-text)]" />
        <div><p className="mb-1 text-xs font-bold uppercase tracking-widest text-[var(--accent-text)]">Boardly admission toolkit</p>
        <h1 className="text-2xl font-bold sm:text-3xl">Aggregate calculator</h1>
        <p className="mt-1 text-[var(--text-muted)]">Compare admission routes, see how each score counts, and check the official criteria.</p></div>
      </header>
      <section className={panel}>
        <div className="mb-5 flex flex-col items-center gap-3 text-center sm:flex-row sm:gap-5 sm:text-start">
          <AdmissionTrackLogo key={trackId} id={trackId} />
          <div className="min-w-0">
            <p className="mb-1 text-xs font-bold uppercase tracking-widest text-[var(--accent-text)]">Selected {track.examOnly ? 'exam' : 'admission track'}</p>
            <h2 className="break-words text-xl font-bold sm:text-2xl">{track.name}</h2>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="font-semibold">University or admission track
            <select className={control} value={trackId} onChange={e => setTrackId(e.target.value)}>
              {([[false, 'Universities and admission tracks'], [true, 'Other Boardly exam banks']] as const).map(([examOnly, label]) =>
                <optgroup key={label} label={label}>
                  {entries.filter(([, item]) => Boolean(item.examOnly) === examOnly).map(([id, item]) =>
                    <option key={id} value={id}>{item.name}</option>)}
                </optgroup>
              )}
            </select>
          </label>
          {track.routes && <label className="font-semibold">Admission route
            <select className={control} value={routeIndex} onChange={e => setRouteIndex(Number(e.target.value))}>
              {track.routes.map((r, i) => <option key={r.label} value={i}>{r.label}</option>)}
            </select>
          </label>}
        </div>
        {!route && <p className="mt-4 font-semibold">No fixed aggregate for this selection</p>}
        {track.note && <p className="mt-2 text-sm text-[var(--text-muted)]">{track.note}</p>}
        <a href={track.source} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[var(--accent-text)] underline">{track.examOnly ? 'Official exam information' : 'Official admission criteria'} <ExternalLink size={14} /></a>
      </section>
      {route && <ScoreForm key={trackId + ':' + routeIndex} route={route} />}
      <p className="pb-4 text-sm text-[var(--text-muted)]">Free, no account required. Your marks stay in this browser tab. Estimates don’t check admission eligibility or guarantee a seat.</p>
    </article>
  </div>;
}

import { useState } from 'react';
import { Calculator, ExternalLink } from 'lucide-react';
import { admissionTracks, weightedPoints, type AdmissionRoute } from '@/constants/admissionAggregates';

const control = 'mt-1 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-base text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]';
const panel = 'rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7';

function ScoreForm({ route }: { route: AdmissionRoute }) {
  const [scores, setScores] = useState(() => route.criteria.map(() => ({ earned: '', total: '100' })));
  const points = scores.map(({ earned, total }, i) => weightedPoints(earned, total, route.criteria[i][1]));
  const complete = points.every(p => p !== null);
  function update(index: number, field: 'earned' | 'total', value: string) {
    setScores(previous => previous.map((row, i) => i === index ? { ...row, [field]: value } : row));
  }
  return <div className="grid gap-4 md:grid-cols-[3fr_2fr] md:items-start">
    <section className={panel}>
      <h2 className="text-xl font-bold">Your scores</h2>
      <p className="mt-1 text-sm text-[var(--text-muted)]">Enter a percentage out of 100, or use the marks and total on your result card.</p>
      {route.criteria.map(([label, weight], i) => {
        const fixed = label.includes('percentile');
        const invalid = Boolean(scores[i].earned && scores[i].total && points[i] === null);
        return <fieldset key={label} className="mt-5">
          <legend className="font-semibold">{label} <span className="text-sm text-[var(--accent-text)]"> · {weight}%</span></legend>
          <div className="mt-1 grid grid-cols-2 gap-3">
            {(['earned', 'total'] as const).map(field => <label key={field} className="text-sm text-[var(--text-muted)]">
              {field === 'earned' ? (fixed ? 'Reported percentile' : 'Obtained') : 'Out of'}
              <input className={control} type="number" inputMode="decimal" step="any" min="0"
                aria-invalid={invalid} aria-describedby={invalid ? 'score-error-' + i : undefined}
                readOnly={fixed && field === 'total'} value={scores[i][field]}
                onChange={e => update(i, field, e.target.value)} />
            </label>)}
          </div>
          {invalid && <p id={'score-error-' + i} className="mt-2 text-sm text-[var(--accent-text)]">Use a positive total and a score between zero and that total.</p>}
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
    </section>
  </div>;
}

export default function AggregateCalculatorPage() {
  const [trackId, setTrackId] = useState('nust-net');
  const [routeIndex, setRouteIndex] = useState(0);
  const track = admissionTracks[trackId];
  const route = track.routes?.[routeIndex];
  const entries = Object.entries(admissionTracks).sort(([, a], [, b]) => a.name.localeCompare(b.name));
  return <article className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 text-[var(--text)] sm:px-6">
    <header className="mb-6 flex items-center gap-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7">
      <Calculator aria-hidden className="size-12 shrink-0 rounded-xl bg-[var(--accent-soft)] p-2.5 text-[var(--accent-text)]" />
      <div><p className="mb-1 text-xs font-bold uppercase tracking-widest text-[var(--accent-text)]">Boardly admission toolkit</p>
      <h1 className="text-2xl font-bold sm:text-3xl">Aggregate calculator</h1>
      <p className="mt-1 text-[var(--text-muted)]">Compare admission routes, see how each score counts, and check the official criteria.</p></div>
    </header>
    <section className={panel}>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="font-semibold">University or admission track
          <select className={control} value={trackId} onChange={e => { setTrackId(e.target.value); setRouteIndex(0); }}>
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
  </article>;
}

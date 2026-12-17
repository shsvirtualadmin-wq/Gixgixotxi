import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useUserProfile } from '@/hooks/useUserProfile';
import {
  admissionTracks,
  type AdmissionRoute,
} from '@/constants/admissionAggregates';
import { programsFor, subjectName, interests } from '@/utils/programFit';

type Props = { trackId: string; route: AdmissionRoute; points: number[] };
export function ProgramMatches(props: Props) {
  const { profile } = useUserProfile();
  return (
    <ProgramReport
      {...props}
      subjects={Array.isArray(profile?.subjects) ? profile.subjects : []}
    />
  );
}
export function ProgramReport({
  trackId,
  route,
  points,
  subjects,
}: Props & { subjects: string[] }) {
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState(false);
  const [interest, setInterest] = useState('');
  const saved = interests(interest ? [interest] : subjects);
  const results = programsFor(trackId, route, points, saved);
  const filtered = results.filter(
    (r) =>
      (!focus || !saved.length || r.related.length) &&
      query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .every((q) => (r.name + ' ' + r.detail).toLowerCase().includes(q)),
  );
  const groups = [
    filtered.filter((r) => r.met),
    filtered.filter((r) => !r.met),
  ];
  const first =
    filtered.find(
      (r) =>
        r.related.length &&
        !r.block &&
        !r.met &&
        r.goal &&
        r.goal.needed <= r.goal.maximum,
    ) ||
    filtered.find((r) => r.related.length) ||
    filtered[0];
  return (
    <section
      aria-label="Program matches"
      className="md:col-span-2 min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6 space-y-4 text-sm"
    >
      <h2 className="text-xl font-bold">Which programs fit your score?</h2>
      <p>
        Historical cutoffs are a guide. Confirm your subjects, test route, quota
        and minimum marks with the{' '}
        <a
          className="underline"
          target="_blank"
          rel="noreferrer"
          href={
            trackId === 'nust-net'
              ? 'https://nust.edu.pk/admissions/undergraduates/eligibility-criteria-for-ug-programmes/'
              : admissionTracks[trackId].source
          }
        >
          official eligibility rules
        </a>
        .
      </p>
      {saved.length > 0 && (
        <p>
          Based on your practice subjects · {saved.map(subjectName).join(', ')}
        </p>
      )}
      {!results.length ? (
        <p>
          {trackId === 'air-university'
            ? 'Your calculator uses Kamra criteria. The available percentages cover Islamabad.'
            : 'No comparable historical percentages are available for this admission route.'}{' '}
          Set a personal target above to calculate the score you need.
        </p>
      ) : (
        <>
          {trackId === 'nust-net' && (
            <p>
              Using previous percentages. The 2026 list gives ranks, which
              cannot be compared directly with your aggregate.
            </p>
          )}
          {trackId === 'uet-ecat' && (
            <p>Showing A1 open merit for comparable programs only.</p>
          )}
          {trackId === 'fast-nuces' && (
            <p>
              FAST records combine different test routes. Check the route before
              using a target.
            </p>
          )}
          <label className="block font-semibold">
            Subject of interest
            <select className="mt-2 block w-full min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base"
              value={interest} onChange={event => { setInterest(event.target.value); setFocus(false); }}>
              <option value="">{interests(subjects).length ? 'Use my saved subjects' : 'Browse without a recommendation'}</option>
              {['physics', 'mathematics', 'computer-science', 'chemistry', 'biology', 'english', 'statistics', 'analytical'].map(key =>
                <option key={key} value={key}>{subjectName(key)}</option>)}
            </select>
          </label>
          <input
            className="w-full min-w-0 rounded-xl border border-[var(--border)] px-3 min-h-11 bg-[var(--surface)] text-base"
            type="search"
            placeholder="Find a program or campus"
            aria-label="Find a program or campus"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {!!saved.length && (
            <label className="flex gap-2 items-center min-h-11">
              <input
                className="size-5 accent-[var(--accent)]"
                type="checkbox"
                checked={focus}
                onChange={(e) => setFocus(e.target.checked)}
              />
              Only programs related to my subjects
            </label>
          )}
          {!first ? (
            <p>No matches. Try another search or show all subjects.</p>
          ) : (
            <>
              {groups[0].length > 0 && (
                <p className="font-semibold">
                  Within historical range ·{' '}
                  {[...new Set(groups[0].map((r) => r.name))]
                    .slice(0, 4)
                    .join(' · ')}
                </p>
              )}
            {first.related.length > 0 && !first.block && (<div className="rounded-xl bg-[var(--accent-soft)] p-4 space-y-2">
                <h3 className="font-bold">
                Your subject match · {first.name}
                </h3>
                <Detail item={first} />
              </div>)}
              {groups.map(
                (rows, i) =>
                  rows.length > 0 && (
                    <section key={i}>
                      <h3 className="font-bold mb-2">
                        {i
                          ? 'Below cutoff or minimum'
                          : 'At or above past cutoff'}{' '}
                        · {new Set(rows.map((r) => r.name)).size} programs
                      </h3>
                      <ul className="divide-y divide-[var(--border)]">
                        {[...new Set(rows.map((r) => r.name))].map((name) => {
                          const options = rows.filter((r) => r.name === name);
                          return (
                            <ProgramRow
                              key={name}
                              name={name}
                              options={options}
                            />
                          );
                        })}
                      </ul>
                    </section>
                  ),
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
function Detail({ item: r }: { item: ReturnType<typeof programsFor>[number] }) {
  const { goal, current } = r;
  const extra = goal
    ? Math.max(0, Math.ceil((goal.needed - current) * 100 - 1e-7) / 100)
    : 0;
  const unit = goal?.kind === 'percentage' ? 'percentage points' : 'marks';
  const subject = r.related[0];
  const practiceSubject =
    subject === 'analytical'
      ? 'analytical-reasoning'
      : subject === 'statistics'
        ? 'mathematics'
        : subject;
  const effort = goal ? extra / goal.maximum : 0;
  return (
    <>
      <p>
        {r.detail} ·{' '}
        <a href={r.url} target="_blank" rel="noreferrer" className="underline">
          {r.year} · {r.label}
        </a>
      </p>
      <p>
        <strong>{r.cutoff}%</strong> ·{' '}
        {Math.abs(r.gap) < 1e-8
          ? 'Exactly at cutoff'
          : Number(Math.abs(r.gap).toFixed(4)) +
            ' aggregate points ' +
            (r.gap > 0 ? 'below' : 'above')}
      </p>
      {r.block ? (
        <p>{r.block}</p>
      ) : goal && goal.needed > goal.maximum ? (
        <p>
          Even a full test score would fall short with these academic marks.
          Compare other campuses.
        </p>
      ) : (
        <>
          {r.minimum > current + 1e-8 && (
            <p>Minimum test percentage required · {r.minimum}%</p>
          )}
          {goal && extra > 0 && (
            <p className="font-semibold">
              {goal.label} · Aim for {goal.needed}
              {goal.kind === 'percentage' ? '%' : ' / ' + goal.maximum} (+
              {extra} {unit}) with your other scores unchanged.
            </p>
          )}
          {!goal && !r.met && (
            <p>
              This route uses academic marks only. Test practice cannot change
              this aggregate.
            </p>
          )}
          {goal && (
            <p>
              Suggested weekly practice
              {subject ? ' · ' + subjectName(subject) : ''} —{' '}
              {r.met
                ? 'one timed set to maintain your score.'
                : effort <= 0.05
                  ? 'two focused sets and a timed retest.'
                  : effort <= 0.15
                    ? 'four focused sets and one mock exam.'
                    : 'five topic sessions and two timed mocks. Review missed questions after each session.'}
            </p>
          )}
          {goal && (
            <Link
              className="inline-flex min-h-11 items-center font-semibold underline"
              to={
                practiceSubject
                  ? '/dashboard/practice?subject=' +
                    encodeURIComponent(practiceSubject)
                  : '/dashboard/practice'
              }
            >
              Practise
              {practiceSubject ? ' ' + subjectName(practiceSubject) : ' now'}
            </Link>
          )}
        </>
      )}
    </>
  );
}

function ProgramRow({
  name,
  options,
}: {
  name: string;
  options: ReturnType<typeof programsFor>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        className="w-full py-3 text-start font-semibold"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden>{open ? '− ' : '+ '}</span>
        {name} · {options.length} {options.length === 1 ? 'record' : 'records'}
        {options[0].related.length ? ' · Subject match' : ''}
      </button>
      {open &&
        options.map((r, j) => (
          <div key={j} className="pb-4 space-y-1">
            <Detail item={r} />
          </div>
        ))}
    </li>
  );
}
